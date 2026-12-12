const { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');

const output = join(__dirname, 'dist');
// Lista dozwolonych plików; stare artefakty nie mogą ujawnić backendu lub kopii SQL.
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const file of ['_headers', '_redirects']) {
    cpSync(join(__dirname, file), join(output, file));
}

for (const path of ['assets', 'js']) {
    cpSync(join(__dirname, path), join(output, path), { recursive: true });
}

const html = readFileSync(join(__dirname, 'index.html'), 'utf8');
writeFileSync(join(output, 'index.html'), html);
