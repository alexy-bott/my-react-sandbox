import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {existsSync, rmSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {mkdtemp, mkdir, realpath, rm, symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import test from 'node:test'
import {ensureSafeParentDirectory, resolveTaskDirectory} from './task-paths.mjs'

const projectRoot = resolve('/sandbox-project')
const groupRoot = resolve(projectRoot, 'src', 'tasks', 'hooks')

function resolveChoice(choice) {
  return resolveTaskDirectory({
    projectRoot,
    groupRoot,
    choice,
    defaultName: 'use-example',
  })
}

test('uses the suggested folder when the user presses Enter', () => {
  assert.equal(resolveChoice(''), resolve(groupRoot, 'use-example'))
})

test('accepts a custom path inside the selected category', () => {
  assert.equal(
    resolveChoice('src/tasks/hooks/custom-hook'),
    resolve(groupRoot, 'custom-hook'),
  )
})

test('normalizes Windows separators in a relative path', () => {
  assert.equal(
    resolveChoice('src\\tasks\\hooks\\custom-hook'),
    resolve(groupRoot, 'custom-hook'),
  )
})

test('rejects absolute POSIX and Windows paths', () => {
  assert.throws(() => resolveChoice('/tmp/outside-task'), /относительный путь/)
  assert.throws(() => resolveChoice('C:\\temp\\outside-task'), /относительный путь/)
  assert.throws(() => resolveChoice('\\\\server\\share\\outside-task'), /относительный путь/)
})

test('rejects traversal segments even when the normalized path would return inside', () => {
  assert.throws(
    () => resolveChoice('src/tasks/hooks/../hooks/other-task'),
    /сегмент "\.\."/,
  )
})

test('rejects paths outside the selected category and the category root itself', () => {
  assert.throws(
    () => resolveChoice('src/tasks/components/wrong-category'),
    /внутри выбранной категории/,
  )
  assert.throws(
    () => resolveChoice('src/tasks/hooks'),
    /внутри выбранной категории/,
  )
})

async function createTestDirectories(t) {
  const root = await mkdtemp(join(tmpdir(), 'sandbox-task-paths-'))
  const group = join(root, 'hooks')
  await mkdir(group)
  t.after(() => rm(root, {recursive: true, force: true}))
  return {root, group}
}

test('creates missing parent directories only inside the category', async (t) => {
  const {group} = await createTestDirectories(t)
  const parent = join(group, 'nested', 'parent')
  const actualParent = await ensureSafeParentDirectory(group, parent)

  assert.equal(actualParent, await realpath(parent))
})

test('rejects a parent directory outside the category without creating it', async (t) => {
  const {root, group} = await createTestDirectories(t)
  const outside = join(root, 'outside', 'parent')

  await assert.rejects(
    ensureSafeParentDirectory(group, outside),
    /вне выбранной категории/,
  )
  await assert.rejects(realpath(outside), {code: 'ENOENT'})
})

test('rejects a symbolic link in the parent path', async (t) => {
  const {root, group} = await createTestDirectories(t)
  const outside = join(root, 'outside')
  const link = join(group, 'linked')

  await mkdir(outside)
  try {
    await symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir')
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP', 'UNKNOWN'].includes(error.code)) {
      t.skip('Создание символических ссылок недоступно в этой среде.')
      return
    }
    throw error
  }

  await assert.rejects(
    ensureSafeParentDirectory(group, join(link, 'task')),
    /символическую ссылку/,
  )
})


test('task:new creates a task inside the chosen category', () => {
  const scriptDirectory = dirname(fileURLToPath(import.meta.url))
  const repoRoot = resolve(scriptDirectory, '..')
  const generatorPath = join(scriptDirectory, 'create-task.mjs')
  const folderName = '__generator-smoke-' + randomUUID()
  const taskDirectory = join(repoRoot, 'src', 'tasks', 'hooks', folderName)
  const input = [
    'Generator smoke test',
    '3',
    'useExample.ts',
    'src/tasks/hooks/' + folderName,
  ].join('\n') + '\n'

  assert.equal(existsSync(taskDirectory), false)

  try {
    const result = spawnSync(process.execPath, [generatorPath], {
      cwd: repoRoot,
      input,
      encoding: 'utf8',
      timeout: 10000,
    })

    assert.equal(result.status, 0, (result.stdout || '') + '\n' + (result.stderr || ''))
    assert.ok(existsSync(join(taskDirectory, 'task.md')))
    assert.ok(existsSync(join(taskDirectory, 'useExample.ts')))
    assert.ok(existsSync(join(taskDirectory, 'starter', 'useExample.ts')))
    assert.ok(existsSync(join(taskDirectory, 'solution.ts')))
  } finally {
    rmSync(taskDirectory, {recursive: true, force: true})
  }
})
