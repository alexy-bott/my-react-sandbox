import {existsSync, statSync} from 'node:fs'
import {readFile, readdir} from 'node:fs/promises'
import {dirname, extname, join, relative, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import ts from 'typescript'
import {isPathInside} from './task-paths.mjs'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const srcRoot = join(projectRoot, 'src')
const tasksRoot = join(srcRoot, 'tasks')
const registryPath = join(tasksRoot, 'index.ts')
const reviewRoot = join(tasksRoot, 'review')
const reviewReadmePath = join(reviewRoot, 'README.md')
const allowedCategories = new Set(['components', 'hooks', 'review', 'js-basics'])
const errors = []

function report(message) {
  errors.push(message)
}

function propertyValue(object, name) {
  const property = object.properties.find(
    (item) =>
      ts.isPropertyAssignment(item) &&
      ((ts.isIdentifier(item.name) && item.name.text === name) ||
        (ts.isStringLiteral(item.name) && item.name.text === name)),
  )

  if (!property || !ts.isStringLiteralLike(property.initializer)) return null
  return property.initializer.text
}

function resolveLocalModule(specifier, importerPath, label) {
  if (!specifier.startsWith('.')) return

  const basePath = resolve(dirname(importerPath), specifier)
  const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cjs', '.cts']
  const candidates = extname(basePath)
    ? [basePath]
    : [
        ...extensions.map((extension) => basePath + extension),
        ...extensions.map((extension) => join(basePath, 'index' + extension)),
      ]
  const resolvedPath = candidates.find(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
  )

  if (!resolvedPath) {
    report(label + ': не найден модуль ' + specifier)
    return
  }

  if (!isPathInside(srcRoot, resolvedPath)) {
    report(label + ': импорт выходит за пределы src: ' + specifier)
  }
}

function visitDynamicImports(node, label) {
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
    const argument = node.arguments[0]
    if (!argument || !ts.isStringLiteralLike(argument)) {
      report(label + ': динамический import должен использовать строковый путь.')
    } else {
      resolveLocalModule(argument.text, registryPath, label)
    }
  }

  ts.forEachChild(node, (child) => visitDynamicImports(child, label))
}

async function walkFiles(directory) {
  const entries = await readdir(directory, {withFileTypes: true})
  const files = []

  for (const entry of entries) {
    const fullPath = join(directory, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(fullPath)))
    } else if (entry.isFile()) {
      files.push(fullPath)
    }
  }

  return files
}

function relativeLabel(path) {
  return relative(projectRoot, path).split(sep).join('/')
}

async function checkStarterWorkingFiles(taskDirectory, starterDirectory, label) {
  const starterFiles = await walkFiles(starterDirectory)

  for (const starterFile of starterFiles) {
    const workingPath = relative(starterDirectory, starterFile)
    const candidates = [
      join(taskDirectory, workingPath),
      join(taskDirectory, 'attempts', 'current', workingPath),
    ]
    const hasWorkingFile = candidates.some(
      (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
    )

    if (!hasWorkingFile) {
      report(
        label +
          ': для ' +
          relativeLabel(starterFile) +
          ' не найден соответствующий рабочий файл рядом с task.md или в attempts/current/.',
      )
    }
  }

  return starterFiles.length
}

async function checkMarkdownLinks(markdownPath) {
  const content = await readFile(markdownPath, 'utf8')
  const pattern = /!?\[[^\]]*\]\((<[^>]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\)/g

  for (const match of content.matchAll(pattern)) {
    const destination = match[1].replace(/^<|>$/g, '')
    if (/^(https?:|mailto:|tel:|data:|#)/i.test(destination)) continue

    const localPath = decodeURIComponent(destination.split(/[?#]/)[0])
    if (!localPath) continue

    const target = resolve(dirname(markdownPath), localPath)
    if (!existsSync(target)) {
      report(relativeLabel(markdownPath) + ': не найдена ссылка ' + destination)
    }
  }
}

async function main() {
  const registryContent = await readFile(registryPath, 'utf8')
  const source = ts.createSourceFile(
    registryPath,
    registryContent,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )

  for (const diagnostic of source.parseDiagnostics) {
    report('src/tasks/index.ts: синтаксическая ошибка реестра: ' + diagnostic.messageText)
  }

  const taskVariable = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => Array.from(statement.declarationList.declarations))
    .find((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === 'tasks')

  if (!taskVariable || !taskVariable.initializer || !ts.isArrayLiteralExpression(taskVariable.initializer)) {
    report('src/tasks/index.ts: не найден массив tasks.')
  }

  if (taskVariable && taskVariable.initializer && ts.isArrayLiteralExpression(taskVariable.initializer)) {
    const seenIds = new Set()
    const registeredTaskFiles = new Set()
    const categoryCounts = {}

    for (const [index, element] of taskVariable.initializer.elements.entries()) {
      const label = 'Запись реестра #' + (index + 1)
      if (!ts.isObjectLiteralExpression(element)) {
        report(label + ': ожидался объект задачи.')
        continue
      }

      const id = propertyValue(element, 'id')
      const title = propertyValue(element, 'title')
      const category = propertyValue(element, 'category')

      if (!id) {
        report(label + ': отсутствует строковый id.')
        continue
      }
      if (seenIds.has(id)) report(label + ': повторяющийся id ' + id)
      seenIds.add(id)

      if (!title) report(label + ' (' + id + '): отсутствует title.')
      if (id.includes('\\') || id.startsWith('/') || id.split('/').some((part) => !part || part === '.' || part === '..')) {
        report(label + ' (' + id + '): id содержит недопустимый сегмент пути.')
        continue
      }

      if (category && !allowedCategories.has(category)) {
        report(label + ' (' + id + '): неизвестная категория ' + category)
        continue
      }
      if (!category && id !== '00-sandbox-guide') {
        report(label + ' (' + id + '): только вводная памятка может не иметь категории.')
        continue
      }

      const taskDirectory = category
        ? resolve(tasksRoot, category, ...id.split('/'))
        : resolve(tasksRoot, ...id.split('/'))

      if (!isPathInside(tasksRoot, taskDirectory) || taskDirectory === tasksRoot) {
        report(label + ' (' + id + '): путь задачи выходит за пределы src/tasks.')
        continue
      }

      const taskFile = join(taskDirectory, 'task.md')
      registeredTaskFiles.add(taskFile)
      if (!existsSync(taskFile)) {
        report(label + ' (' + id + '): отсутствует ' + relativeLabel(taskFile))
      }

      const starterDirectory = join(taskDirectory, 'starter')
      if (!existsSync(starterDirectory) || !statSync(starterDirectory).isDirectory()) {
        report(label + ' (' + id + '): отсутствует папка starter/.')
      } else if ((await checkStarterWorkingFiles(taskDirectory, starterDirectory, label + ' (' + id + ')')) === 0) {
        report(label + ' (' + id + '): папка starter/ пуста.')
      }

      if (category) categoryCounts[category] = (categoryCounts[category] ?? 0) + 1
      else categoryCounts.onboarding = (categoryCounts.onboarding ?? 0) + 1
    }

    const taskFiles = (await walkFiles(tasksRoot)).filter((path) => path.endsWith(sep + 'task.md'))
    const discoveredTaskFiles = new Set(taskFiles)

    for (const taskFile of taskFiles) {
      if (!registeredTaskFiles.has(taskFile)) {
        report(relativeLabel(taskFile) + ': task.md отсутствует в реестре.')
      }
    }
    for (const taskFile of registeredTaskFiles) {
      if (!discoveredTaskFiles.has(taskFile)) {
        report(relativeLabel(taskFile) + ': запись реестра не соответствует существующему task.md.')
      }
    }

    for (const statement of source.statements) {
      if (ts.isImportDeclaration(statement) && ts.isStringLiteralLike(statement.moduleSpecifier)) {
        resolveLocalModule(statement.moduleSpecifier.text, registryPath, 'src/tasks/index.ts')
      }
    }
    visitDynamicImports(source, 'src/tasks/index.ts')

    const reviewContent = await readFile(reviewReadmePath, 'utf8')
    const reviewTaskFiles = taskFiles.filter((path) => isPathInside(reviewRoot, path))
    const reviewLinks = new Set()
    const reviewLinkPattern = /\]\(\.\/([^)]+\/task\.md)(?:#[^)]*)?\)/g

    for (const match of reviewContent.matchAll(reviewLinkPattern)) {
      const target = resolve(reviewRoot, decodeURIComponent(match[1]))
      if (reviewLinks.has(target)) {
        report('src/tasks/review/README.md: повторная ссылка на ' + relativeLabel(target))
      }
      reviewLinks.add(target)
      if (!existsSync(target)) {
        report('src/tasks/review/README.md: ссылка ведёт к отсутствующему ' + relativeLabel(target))
      }
    }

    for (const taskFile of reviewTaskFiles) {
      if (!reviewLinks.has(taskFile)) {
        report('src/tasks/review/README.md: нет ссылки на ' + relativeLabel(taskFile))
      }
    }

    for (const markdownPath of [
      join(projectRoot, 'README.md'),
      join(projectRoot, 'TASKS.md'),
      join(projectRoot, 'docs', 'task-migration.md'),
      reviewReadmePath,
    ]) {
      await checkMarkdownLinks(markdownPath)
    }

    if (errors.length === 0) {
      console.log(
        'Структура проверена: ' +
          seenIds.size +
          ' записей реестра, ' +
          taskFiles.length +
          ' task.md; категории: ' +
          Object.entries(categoryCounts)
            .map(([category, count]) => category + ' ' + count)
            .join(', ') +
          '.',
      )
    }
  }

  if (errors.length > 0) {
    console.error('Проверка структуры завершилась с ошибками (' + errors.length + '):')
    for (const error of errors) console.error(' - ' + error)
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error('Ошибка проверки структуры: ' + error.message)
  process.exitCode = 1
})
