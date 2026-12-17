import { File, Paths } from "expo-file-system";
import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";

const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

// The user chooses where to save this file, including OneDrive when installed.
export async function shareBackupFile(contents: string) {
  if (!(await Sharing.isAvailableAsync()))
    throw Error("File sharing is not available on this device.");
  const date = new Date().toISOString().slice(0, 10);
  const file = new File(Paths.cache, `FridgeChef-backup-${date}.json`);
  file.create({ overwrite: true });
  await file.write(contents);
  await Sharing.shareAsync(file.uri, {
    dialogTitle: "Save FridgeChef backup",
    mimeType: "application/json",
  });
}

// Picking a file only loads it for review; the user confirms restoration in the UI.
export async function pickBackupFile(): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: "*/*",
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset || (asset.size !== undefined && asset.size > MAX_BACKUP_BYTES))
    throw Error("Choose a FridgeChef backup smaller than 5 MB.");
  const file = new File(asset.uri);
  if (file.size > MAX_BACKUP_BYTES)
    throw Error("Choose a FridgeChef backup smaller than 5 MB.");
  return file.text();
}
