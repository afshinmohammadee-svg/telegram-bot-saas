// Uploads a compressed catalog/banner image to object storage via the
// Worker and returns its serving path. Falls back to the legacy base64
// data URL when storage is not configured yet (503), so image selection
// keeps working before NEON_S3_* secrets are set.
export async function uploadWorkspaceImage(dataUrl: string): Promise<string> {
  try {
    const response = await fetch("/api/workspace-images", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageDataUrl: dataUrl }),
    });
    if (response.status === 503) return dataUrl;
    const data = await response.json().catch(() => ({})) as { url?: string; error?: string };
    if (!response.ok || !data.url) throw new Error(data.error || "بارگذاری تصویر انجام نشد.");
    return data.url;
  } catch (error) {
    if (error instanceof TypeError) return dataUrl; // network failure: keep legacy behaviour
    throw error;
  }
}
