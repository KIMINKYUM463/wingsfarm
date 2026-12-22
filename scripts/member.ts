/** 운영자용: npm run member -- list | reset <이메일> | delete <이메일> */
import { randomBytes } from 'node:crypto';
import { accountId, deleteAccount, listAccounts, setPassword } from '@/server/member/accounts';

process.env.MEMBERS = '1';
const [action, email] = process.argv.slice(2);

if (action === 'list') {
  for (const a of await listAccounts()) console.log(a.createdAt.slice(0, 10), a.email);
} else if ((action === 'reset' || action === 'delete') && email) {
  const id = accountId(email);
  if (!(await listAccounts()).some((a) => a.id === id)) throw new Error('없는 회원이에요.');
  if (action === 'delete') {
    await deleteAccount(id);
    console.log('탈퇴 처리하고 자료를 모두 지웠어요.');
  } else {
    const password = randomBytes(9).toString('base64url');
    await setPassword(id, password);
    console.log(`임시 비밀번호: ${password}  (로그인한 뒤 설정에서 바꾸라고 알려 주세요)`);
  }
} else console.log('사용법: npm run member -- list | reset <이메일> | delete <이메일>');
