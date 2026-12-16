import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export const gitEnv = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'Mosaic Test',
  GIT_AUTHOR_EMAIL: 'mosaic@example.invalid',
  GIT_COMMITTER_NAME: 'Mosaic Test',
  GIT_COMMITTER_EMAIL: 'mosaic@example.invalid',
}

export async function git(cwd, args, options = {}) {
  const { stdout, stderr } = await execFileAsync('git', ['-C', cwd, ...args], {
    env: { ...gitEnv, ...options.env },
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  }).catch((error) => {
    error.message += `\nstdout: ${error.stdout}\nstderr: ${error.stderr}`
    throw error
  })
  return { stdout, stderr }
}

export async function makeRoot(t, prefix = 'gm-test-') {
  const raw = await mkdtemp(join(tmpdir(), prefix))
  const root = await realpath(raw)
  t.after(async () => {
    await rm(root, { recursive: true, force: true })
    if (raw !== root) await rm(raw, { recursive: true, force: true })
  })
  return root
}

export async function write(path, content) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
}

export async function initRepo(path, files = { 'README.md': '# test\n' }) {
  await mkdir(path, { recursive: true })
  await git(path, ['init', '-q', '-b', 'main'])
  await git(path, ['config', 'user.name', 'Mosaic Test'])
  await git(path, ['config', 'user.email', 'mosaic@example.invalid'])
  for (const [name, content] of Object.entries(files)) {
    await write(join(path, name), content)
  }
  if (Object.keys(files).length > 0) {
    await git(path, ['add', '-A'])
    await git(path, ['commit', '-q', '-m', 'initial'])
  }
}

export async function readText(path) {
  return readFile(path, 'utf8')
}

export function createRegistry(workspaces) {
  const map = new Map(workspaces.map((workspace) => [workspace.id, workspace]))
  return {
    get(id) {
      return map.get(id)
    },
    list() {
      return [...map.values()]
    },
  }
}
