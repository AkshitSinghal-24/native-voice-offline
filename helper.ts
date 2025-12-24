import RNFS from 'react-native-fs';
export async function writeWavToTempFile(
  wavBase64: string,
  filename: string,
): Promise<string> {
  const path = `${RNFS.CachesDirectoryPath}/${filename}`;
  await RNFS.writeFile(path, wavBase64, 'base64');
  return path;
}
