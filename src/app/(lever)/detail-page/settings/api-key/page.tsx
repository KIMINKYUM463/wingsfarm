import { requireAuth } from '@/server/data/auth';
import { getApiKey, getCopyModelSettings } from '@/server/data/settings';
import CenterLayout from '@/app/(lever)/_components/CenterLayout';
import SettingsHeader from './_components/SettingsHeader';
import ApiKeyForm from './_components/ApiKeyForm';
import SharedKeyNotice from './_components/SharedKeyNotice';
import { keysEditable } from '@/server/member/context';
import CopyModelPicker from './_components/CopyModelPicker';

export default async function ApiKeySettingsPage() {
  await requireAuth();
  const [apiKey, copyModel] = await Promise.all([getApiKey(), getCopyModelSettings()]);

  return (
    <>
      <SettingsHeader />
      <CenterLayout maxWClassName="max-w-lg">
        <div className="flex flex-col gap-12">
          {/* 키를 고칠 수 있는 곳에서는 "내 API 키" 한곳에서만 넣는다 */}
          {keysEditable() ? <SharedKeyNotice ready={apiKey !== null} /> : <ApiKeyForm initialData={apiKey} />}
          <CopyModelPicker initialData={copyModel} />
        </div>
      </CenterLayout>
    </>
  );
}
