import {lstat, mkdir, realpath} from 'node:fs/promises'
import {isAbsolute, relative, resolve, sep, win32} from 'node:path'

export function isPathInside(root, target) {
  const relativePath = relative(root, target)

  return (
    relativePath === '' ||
    (relativePath !== '..' &&
      !relativePath.startsWith('..' + sep) &&
      !isAbsolute(relativePath))
  )
}

export function resolveTaskDirectory({projectRoot, groupRoot, choice, defaultName}) {
  if (
    !defaultName ||
    defaultName.includes('/') ||
    defaultName.includes('\\') ||
    defaultName === '.' ||
    defaultName === '..'
  ) {
    throw new Error('Некорректное имя папки задачи.')
  }

  const input = choice.trim()
  if (!input) return resolve(groupRoot, defaultName)

  if (
    input.includes('\0') ||
    isAbsolute(input) ||
    win32.isAbsolute(input) ||
    /^[a-z]:/i.test(input) ||
    /^[\\/]/.test(input)
  ) {
    throw new Error('Укажите относительный путь внутри выбранной категории.')
  }

  if (input.split(/[\\/]+/).includes('..')) {
    throw new Error('Путь не должен содержать сегмент "..".')
  }

  const normalizedInput = input.replace(/[\\/]+/g, sep)
  const target = resolve(projectRoot, normalizedInput)

  if (target === groupRoot || !isPathInside(groupRoot, target)) {
    throw new Error('Папка должна находиться внутри выбранной категории src/tasks.')
  }

  return target
}

export async function ensureSafeParentDirectory(groupRoot, targetParent) {
  const rootInfo = await lstat(groupRoot)
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new Error('Каталог категории должен быть обычной папкой, не символической ссылкой.')
  }

  const realGroupRoot = await realpath(groupRoot)
  if (!isPathInside(realGroupRoot, targetParent)) {
    throw new Error('Родительская папка задачи находится вне выбранной категории.')
  }

  const relativeParent = relative(realGroupRoot, targetParent)
  let current = realGroupRoot

  for (const segment of relativeParent.split(sep).filter(Boolean)) {
    current = resolve(current, segment)

    try {
      const info = await lstat(current)
      if (info.isSymbolicLink()) {
        throw new Error('Путь задачи не должен проходить через символическую ссылку.')
      }
      if (!info.isDirectory()) {
        throw new Error('Часть пути задачи уже занята не папкой.')
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error

      try {
        await mkdir(current)
      } catch (createError) {
        if (createError.code !== 'EEXIST') throw createError
      }

      const info = await lstat(current)
      if (info.isSymbolicLink() || !info.isDirectory()) {
        throw new Error('Не удалось безопасно создать родительскую папку задачи.', {cause: error})
      }
    }
  }

  const realParent = await realpath(targetParent)
  if (!isPathInside(realGroupRoot, realParent)) {
    throw new Error('Родительская папка задачи после разрешения пути оказалась вне категории.')
  }

  return realParent
}
