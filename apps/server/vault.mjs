import { spawn } from 'node:child_process';
// Secrets travel through stdin, never arguments or plaintext files.
export async function vault(action, value) {
  if (process.platform !== 'win32') throw new Error('本机凭据加密需要 Windows');
  if (String(value).startsWith('aesgcm:')) throw new Error('此凭据来自旧服务器版本，请在本机重新填写');
  return new Promise((resolve, reject) => {
    const expression =
      action === 'protect'
        ? '[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($v),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))'
        : '[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($v),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))';
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Add-Type -AssemblyName System.Security; $v=[Console]::In.ReadToEnd(); ${expression}`,
      ],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.resume();
    child.on('error', () => reject(new Error('无法启动 Windows 凭据加密服务')));
    child.on('close', (code) =>
      code === 0
        ? resolve(out.trim())
        : reject(new Error('无法读取密钥，请在当前 Windows 账户重新填写')),
    );
    child.stdin.end(value);
  });
}
