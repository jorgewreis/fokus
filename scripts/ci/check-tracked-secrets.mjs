import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';

const pilotPaths = [
  'apps/law-api',
  'apps/law-web',
  'packages/auth',
  'packages/config',
  'packages/contracts',
  'packages/ui',
  'packages/workspace',
];

const trackedFiles = execFileSync('git', ['ls-files', '-z', '--', ...pilotPaths], {
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean);

const secretLikeNames = trackedFiles.filter((file) => {
  const name = basename(file);
  if (/^\.env(?:$|\.)/.test(name) && name !== '.env.example') return true;
  return /^(?:id_(?:rsa|ed25519)|.+\.(?:pem|p12|pfx))$/i.test(name);
});

if (secretLikeNames.length > 0) {
  console.error('Tracked secret-like files are not allowed in the Law pilot paths:');
  for (const file of secretLikeNames) console.error(`- ${file}`);
  process.exitCode = 1;
} else {
  console.log('No tracked secret-like files found in the Law pilot paths.');
}
