export interface HtmlOptions {
  styles: string;
  script: string;
  componentEditorOrigin: string;
}

export function renderHtml(options: HtmlOptions): string {
  return `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><title>AniAny Debugger</title><link rel="icon" href="data:,"><style>${options.styles}</style></head><body class="bg-background text-foreground font-sans text-[13px] antialiased"><div id="root" class="h-full"></div><script>window.__ANIANY_COMPONENT_EDITOR__=${JSON.stringify(options.componentEditorOrigin)}</script><script>${options.script}</script></body></html>`;
}
