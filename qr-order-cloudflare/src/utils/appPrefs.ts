import type { PrintPaperSize } from './printReceipt';

export type AppFontFamily = 'system' | 'be-vietnam' | 'roboto' | 'serif';
export type AppFontScale = 'sm' | 'md' | 'lg' | 'xl';
export type KitchenPrintMode = 'kitchen' | 'cup_label';

export interface AppPrefs {
  fontFamily: AppFontFamily;
  fontScale: AppFontScale;
  autoPrintKitchen: boolean;
  kitchenPrintMode: KitchenPrintMode;
  kitchenPaperSize: PrintPaperSize;
  kitchenCopies: 1 | 2;
}

const PREFS_KEY = 'orderqr_app_prefs_v1';

export const DEFAULT_APP_PREFS: AppPrefs = {
  fontFamily: 'system',
  fontScale: 'md',
  autoPrintKitchen: false,
  kitchenPrintMode: 'kitchen',
  kitchenPaperSize: '80mm',
  kitchenCopies: 1,
};

export const FONT_FAMILY_OPTIONS: { id: AppFontFamily; label: string; css: string; sample: string }[] = [
  { id: 'system', label: 'Mặc định', css: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', sample: 'Gọn nhanh & sắc nét' },
  { id: 'be-vietnam', label: 'Be Vietnam Pro', css: '"Be Vietnam Pro", system-ui, sans-serif', sample: 'Hiện đại, chuẩn tiếng Việt' },
  { id: 'roboto', label: 'Roboto', css: 'Roboto, Arial, Helvetica, sans-serif', sample: 'Cân đối, dễ đọc trên bếp' },
  { id: 'serif', label: 'Cổ điển', css: 'Georgia, "Times New Roman", serif', sample: 'Sang trọng, hợp quán ăn/cafe' },
];

export const FONT_SCALE_OPTIONS: { id: AppFontScale; label: string; px: string; desc: string }[] = [
  { id: 'sm', label: 'Nhỏ', px: '14px', desc: 'Hiển thị nhiều thông tin' },
  { id: 'md', label: 'Chuẩn', px: '16px', desc: 'Cân đối, dễ nhìn' },
  { id: 'lg', label: 'To', px: '17.5px', desc: 'Rõ ràng khi bận rộn' },
  { id: 'xl', label: 'Rất to', px: '19px', desc: 'Dễ đọc từ xa trên bếp' },
];

export function getAppPrefs(): AppPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_APP_PREFS };
    const parsed = JSON.parse(raw) as Partial<AppPrefs>;
    return {
      ...DEFAULT_APP_PREFS,
      ...parsed,
      kitchenCopies: parsed.kitchenCopies === 2 ? 2 : 1,
    };
  } catch {
    return { ...DEFAULT_APP_PREFS };
  }
}

export function saveAppPrefs(next: AppPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  applyAppPrefs(next);
}

export function applyAppPrefs(prefs: AppPrefs): void {
  if (typeof document === 'undefined') return;
  const font = FONT_FAMILY_OPTIONS.find((f) => f.id === prefs.fontFamily) || FONT_FAMILY_OPTIONS[0];
  const scale = FONT_SCALE_OPTIONS.find((s) => s.id === prefs.fontScale) || FONT_SCALE_OPTIONS[1];
  const root = document.documentElement;
  root.style.setProperty('--app-font-family', font.css);
  root.style.fontSize = scale.px;
  document.body.style.fontFamily = font.css;
}
