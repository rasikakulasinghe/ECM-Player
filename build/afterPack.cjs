// Writes the app icon and version details into the packaged .exe. electron-builder
// skips both while `win.signAndEditExecutable` is false, which would leave
// Electron's icon on the installed app, its shortcuts and the taskbar, and
// "Electron" as its name in Task Manager and the file's properties.
// `resedit` comes with electron-builder, which uses it on the same file.
const { readFile, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const ResEdit = require('resedit')

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return

  const iconPath = await context.packager.getIconPath()
  if (!iconPath) throw new Error('afterPack: no icon configured (build.win.icon)')

  const exePath = join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`)
  const exe = ResEdit.NtExecutable.from(await readFile(exePath))
  const resources = ResEdit.NtExecutableResource.from(exe)
  const icons = ResEdit.Data.IconFile.from(await readFile(iconPath)).icons.map((i) => i.data)

  // Replace the group Windows picks for the exe (the first one), keeping its id.
  const [group] = ResEdit.Resource.IconGroupEntry.fromEntries(resources.entries)
  if (!group) throw new Error(`afterPack: ${exePath} has no icon to replace`)
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons)

  writeVersionInfo(resources.entries, context.packager.appInfo, exePath)

  resources.outputResource(exe)
  await writeFile(exePath, Buffer.from(exe.generate()))
}

/** The strings Windows shows for the exe, as electron-builder would have set them. */
function writeVersionInfo(entries, appInfo, exePath) {
  const [info] = ResEdit.Resource.VersionInfo.fromEntries(entries)
  const [language] = info ? info.getAllLanguagesForStringValues() : []
  if (!language) throw new Error(`afterPack: ${exePath} has no version details to replace`)

  const version = appInfo.getVersionInWeirdWindowsForm()
  info.setFileVersion(version, language.lang)
  info.setProductVersion(version, language.lang)
  info.setStringValues(language, {
    ProductName: appInfo.productName,
    // Task Manager shows this one.
    FileDescription: appInfo.productName,
    CompanyName: appInfo.companyName,
    LegalCopyright: appInfo.copyright,
    InternalName: appInfo.productFilename,
    OriginalFilename: `${appInfo.productFilename}.exe`
  })
  info.outputToResourceEntries(entries)
}
