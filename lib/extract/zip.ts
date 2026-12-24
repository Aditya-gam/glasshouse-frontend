import { BlobReader, BlobWriter, ZipWriter } from "@zip.js/zip.js/lib/zip-core.js";

import type { ExtractedMember } from "./extract";

/**
 * Pack the extracted members into one zip for the upload. The upload passes through the web host,
 * which refuses large request bodies (4.5 MB on Vercel), and exports are text that compresses well.
 * The backend reads members by these exact names and applies its own limits to what they unpack to.
 */
export async function zipMembers(files: ExtractedMember[]): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter("application/zip"), { useWebWorkers: false });
  for (const { name, data } of files) await writer.add(name, new BlobReader(data));
  return writer.close();
}
