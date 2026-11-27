export interface SaveFileHandle {
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}

interface SaveWindow extends Window {
  showSaveFilePicker?(options?: unknown): Promise<SaveFileHandle>;
}

function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** 优先用系统保存对话框（可覆盖原文件）；不支持时退回下载。 */
export async function saveJson(name: string, text: string): Promise<"picker" | "download"> {
  const picker = (window as SaveWindow).showSaveFilePicker;
  if (picker) {
    const handle = await picker.call(window, {
      suggestedName: name,
      types: [{ description: "SceneDocument", accept: { "application/json": [".json"] } }],
    });
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
    return "picker";
  }
  downloadText(name, text);
  return "download";
}
