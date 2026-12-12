import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compile, createFileManager } from '@noir-lang/noir_wasm';

const root = fileURLToPath(new URL('.', import.meta.url));
const { program } = await compile(createFileManager(root), undefined, () => {});
await mkdir(new URL('./target/', import.meta.url), { recursive: true });
await writeFile(new URL('./target/policy.json', import.meta.url), JSON.stringify(program));
console.log(`Compiled Leash Noir policy (${program.bytecode.length / 2} bytes)`);
