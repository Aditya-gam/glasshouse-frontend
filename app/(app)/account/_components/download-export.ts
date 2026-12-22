/**
 * Fetch the export bundle and hand it to the browser as a file. A plain link would save the
 * refusal itself as the download; this can say why there is no file.
 *
 * "gone": the backend answers 404 for every refusal alike (expired, not the caller's, or holding
 * findings the user no longer consents to).
 */
export async function downloadExport(runId: string): Promise<"ok" | "gone" | "error"> {
  let bundle: Blob;
  try {
    const response = await fetch(`/api/export/${runId}`);
    if (response.status === 404) return "gone";
    if (!response.ok) return "error";
    bundle = await response.blob();
  } catch {
    return "error";
  }
  const url = URL.createObjectURL(bundle);
  const link = document.createElement("a");
  link.href = url;
  link.download = "glasshouse-export.zip";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // some browsers read it after the click
  return "ok";
}
