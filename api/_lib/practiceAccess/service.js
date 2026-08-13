import { DEFAULT_LIMITS } from './constants.js';
import { InspectorError } from './errors.js';
import { SafeHttpClient, RequestBudget } from './safeHttp.js';
import { OdsClient } from './ods.js';
import { extractPage } from './pageParser.js';
import { selfDeclaredValidation, validatePractice } from './validator.js';
import { crawlPracticeWebsite } from './crawler.js';
import { runPracticeAccessAudit } from './audit.js';
import { buildInspectionReport, buildValidationFailedReport } from './report.js';
import { normalizeSubmittedUrl } from './urlSafety.js';
import { isAutomatedChallengeResponse, recoverAutomatedChallenge } from './challengeRecovery.js';

export class PracticeAccessInspectionService {
  constructor({
    store,
    limits = {},
    now = () => new Date(),
    httpClient,
    odsClient,
    validate = validatePractice,
    crawl = crawlPracticeWebsite,
    audit = runPracticeAccessAudit,
    buildReport = buildInspectionReport,
    buildValidationFailure = buildValidationFailedReport,
    axeSource,
  } = {}) {
    this.store = store;
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.now = now;
    const deadlineAt = Date.now() + this.limits.internalDeadlineMs;
    this.httpClient = httpClient || new SafeHttpClient({
      limits: this.limits,
      budget: new RequestBudget({ maxAttempts: this.limits.maxHttpAttempts, deadlineAt }),
    });
    this.odsClient = odsClient || new OdsClient({ httpClient: this.httpClient, store });
    this.validate = validate;
    this.crawl = crawl;
    this.audit = audit;
    this.buildReport = buildReport;
    this.buildValidationFailure = buildValidationFailure;
    this.axeSource = axeSource;
  }

  async inspect({
    websiteUrl,
    odsCode = '',
    selfDeclaration = null,
    signal,
    progress,
    onResolvedWebsite,
    beforeCrawl,
    onSelfDeclared,
  } = {}) {
    const submitted = normalizeSubmittedUrl(websiteUrl);
    await progress?.({ id: 'homepage', label: 'Open website', message: 'Opening the public homepage safely.' });
    const rootResponse = await this.httpClient.request(submitted, {
      method: 'GET',
      htmlRequired: true,
      maxBytes: this.limits.maxHtmlBytes,
      signal,
    });
    const homepageChallenge = isAutomatedChallengeResponse(rootResponse);
    if ((rootResponse.status < 200 || rootResponse.status >= 400) && !homepageChallenge) {
      throw new InspectorError(`The website returned HTTP ${rootResponse.status}.`, {
        code: 'homepage_unavailable',
        status: 422,
        retryable: rootResponse.status >= 500,
        publicMessage: 'The practice homepage could not be opened successfully. Check the address and try again.',
      });
    }
    await progress?.({
      id: 'homepage',
      label: 'Open website',
      message: homepageChallenge
        ? 'The homepage requested browser verification; checking passive public discovery sources.'
        : 'Homepage opened safely.',
      completed: homepageChallenge ? undefined : 1,
      total: 1,
    });
    const resolved = await onResolvedWebsite?.(rootResponse.finalUrl);
    if (resolved?.report) return resolved.report;

    const recovery = await recoverAutomatedChallenge({
      rootResponse,
      httpClient: this.httpClient,
      signal,
      limits: this.limits,
    });
    if (homepageChallenge) {
      await progress?.({
        id: 'homepage',
        label: 'Open website',
        message: recovery ? 'Public practice content was discovered safely.' : 'The automated homepage challenge could not be resolved passively.',
        completed: 1,
        total: 1,
      });
    }
    const validationResponse = recovery?.validationResponse || rootResponse;

    const homepage = extractPage(validationResponse.body, validationResponse.finalUrl, {
      status: validationResponse.status,
      headers: validationResponse.headers,
      tls: validationResponse.tls,
    });
    const automatedValidation = await this.validate({
      page: homepage,
      websiteUrl: rootResponse.finalUrl,
      odsCode,
      odsClient: this.odsClient,
      signal,
      progress,
    });
    const inspectedAt = this.now();
    let validation = automatedValidation;
    if (validation.state === 'unable') {
      if (!selfDeclaration) {
        return this.buildValidationFailure({
          submittedUrl: submitted.toString(),
          normalizedUrl: rootResponse.finalUrl,
          validation,
          inspectedAt,
        });
      }
      // The user takes responsibility for the identity of this website. The
      // automated outcome is retained on the report and the declaration is
      // handed to the caller so it can be rate limited and recorded.
      validation = selfDeclaredValidation({
        declaration: selfDeclaration,
        validation: automatedValidation,
        websiteUrl: rootResponse.finalUrl,
      });
      await onSelfDeclared?.({
        declaration: selfDeclaration,
        automatedValidation,
        validation,
        finalUrl: rootResponse.finalUrl,
        signal,
      });
      await progress?.({
        id: 'validation',
        label: 'Verify practice',
        message: 'Continuing with your own confirmation of this practice.',
        completed: 1,
        total: 1,
      });
    }

    // Domain crawl quotas and locks are intentionally acquired only after the
    // public site has been matched to a GP practice. Validation failures and
    // ODS-code corrections therefore do not consume the scarce crawl quota.
    await beforeCrawl?.({ finalUrl: rootResponse.finalUrl, validation, signal });
    if (signal?.aborted) throw signal.reason || new DOMException('The operation was aborted.', 'AbortError');

    const crawl = await this.crawl({
      rootResponse: recovery?.crawlResponses?.[0] || rootResponse,
      prefetchedResponses: recovery?.crawlResponses?.slice(1) || [],
      websiteRootUrl: rootResponse.finalUrl,
      recoveryLimitation: recovery?.limitation || null,
      httpClient: this.httpClient,
      signal,
      progress,
      limits: this.limits,
      axeSource: this.axeSource,
    });
    if (signal?.aborted && signal.reason?.code !== 'inspection_deadline') {
      throw signal.reason || new DOMException('The operation was aborted.', 'AbortError');
    }
    if (signal?.aborted && !crawl.stoppedReason) {
      crawl.stoppedReason = 'The inspection time limit was reached before every selected check completed.';
    }
    await progress?.({ id: 'analysis', label: 'Analyse access', message: 'Applying the versioned access checks.' });
    const findings = this.audit({ crawl, validation, inspectedAt });
    const report = this.buildReport({
      submittedUrl: submitted.toString(),
      normalizedUrl: rootResponse.finalUrl,
      validation,
      crawl,
      findings,
      inspectedAt,
    });
    if (!signal?.aborted) {
      await progress?.({ id: 'analysis', label: 'Analyse access', message: 'Report ready.', completed: 1, total: 1 });
    }
    return report;
  }
}

export function createPracticeAccessInspectionService(options = {}) {
  return new PracticeAccessInspectionService(options);
}

export async function inspectPracticeAccess(input, options = {}) {
  return createPracticeAccessInspectionService(options).inspect(input);
}
