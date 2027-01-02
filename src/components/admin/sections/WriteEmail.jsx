import { callPrivateApi } from '../../../utils/account.js';
import BroadcastStudio from '../broadcast/BroadcastStudio';
import { useLoad } from '../portal/hooks.js';
import { LoadState, Page } from '../portal/ui';

const loadNews = async () => (await callPrivateApi('/api/admin/news')).news;

export default function WriteEmail({ admin }) {
  const { data: news, error, loading, reload } = useLoad(loadNews);
  return (
    <Page title="Write an email" intro="An update or a news round-up, with pictures, links and buttons, for every verified subscriber.">
      <LoadState loading={loading && !news} error={error} retry={reload} />
      {news && <BroadcastStudio newsItems={news} adminEmail={admin.email} />}
    </Page>
  );
}
