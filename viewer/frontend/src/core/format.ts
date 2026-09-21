export function text(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join('\n');
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if (v.text != null) return text(v.text);
    if (v.thinking != null) return text(v.thinking);
    if (v.content != null) return text(v.content);
    if (v.message != null) return text(v.message);
  }
  return JSON.stringify(value, null, 2);
}
export function timestamp(value: string | number | null, locale = 'zh') {
  if (value === null || value === '' || value === 0) return '';
  const numeric = typeof value === 'number' ? value : /^\d+(\.\d+)?$/.test(value) ? Number(value) : null;
  const time = new Date(numeric === null ? value : numeric < 1e12 ? numeric * 1000 : numeric);
  return Number.isNaN(time.getTime()) ? '' : time.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US', {hour12: false});
}
export function downloadJson(data: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type:'application/json'}));
  download(url, filename); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function download(url: string, filename = '') {
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.append(a); a.click(); a.remove();
}
