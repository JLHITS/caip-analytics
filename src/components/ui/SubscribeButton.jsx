import React, { useState } from 'react';
import { Mail, Bell } from 'lucide-react';
import { trackEvent } from '../../firebase/config';
import CaipScheduleModal from '../modals/CaipScheduleModal';

/**
 * Reusable subscribe trigger. Opens CAIP.app's one monthly email: the
 * practice's CAIP Analysis, sent when new NHS data is published, with what
 * changed since last month and any CAIP.app news.
 *
 * Props:
 *   odsCode       — when provided, the dialog is locked to that practice
 *   practiceName  — display name to pair with odsCode
 *   signupSource  — analytics tag for where the subscribe was triggered
 *   variant       — 'button' | 'icon' | 'link' (default: 'button')
 *   label         — override visible label on 'button'/'link' variants
 *   className     — extra classes passed to the trigger
 */
const SubscribeButton = ({
  odsCode = null,
  practiceName = null,
  signupSource = 'unknown',
  variant = 'button',
  label,
  className = '',
}) => {
  const [open, setOpen] = useState(false);

  const visibleLabel = label || 'Get the monthly CAIP Analysis';
  const openDialog = () => {
    setOpen(true);
    trackEvent('caip_schedule_opened', { source: signupSource, ...(odsCode ? { ods_code: odsCode } : {}) });
  };

  let triggerNode;
  if (variant === 'icon') {
    triggerNode = (
      <button
        type="button"
        onClick={openDialog}
        title={visibleLabel}
        aria-label={visibleLabel}
        className={`p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors ${className}`}
      >
        <Bell size={18} />
      </button>
    );
  } else if (variant === 'link') {
    triggerNode = (
      <button
        type="button"
        onClick={openDialog}
        className={`text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline inline-flex items-center gap-1 ${className}`}
      >
        <Mail size={13} />
        {visibleLabel}
      </button>
    );
  } else {
    triggerNode = (
      <button
        type="button"
        onClick={openDialog}
        className={`inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold rounded-lg border border-blue-200 text-blue-700 bg-blue-50 hover:bg-blue-100 transition-colors ${className}`}
      >
        <Mail size={16} />
        {visibleLabel}
      </button>
    );
  }

  return (
    <>
      {triggerNode}
      <CaipScheduleModal
        isOpen={open}
        onClose={() => setOpen(false)}
        odsCode={odsCode}
        practiceName={practiceName}
        onConfirmed={(result) => {
          trackEvent('caip_schedule_confirmed', {
            ods_code: result.odsCode,
            signup_source: signupSource,
            joined_existing: Boolean(result.joinedExisting),
            first_analysis: result.firstAnalysis,
          });
        }}
      />
    </>
  );
};

export default SubscribeButton;
