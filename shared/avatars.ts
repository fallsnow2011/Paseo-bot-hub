export interface BotAvatarPreset {
  id: string;
  nameEn: string;
  nameZh: string;
  accent: string;
  svg: string;
}

export const DEFAULT_BOT_AVATAR = "dot-aurora";

export const BOT_AVATAR_PRESETS: readonly BotAvatarPreset[] = [
  {
    id: "dot-aurora",
    nameEn: "Dot Aurora",
    nameZh: "Dot 极光球",
    accent: "#ff7e6b",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <radialGradient id="dot-bg-aurora" cx="35%" cy="28%" r="72%">
      <stop offset="0%" stop-color="#ffd5b8" />
      <stop offset="48%" stop-color="#ff7e6b" />
      <stop offset="100%" stop-color="#7c3aed" />
    </radialGradient>
    <radialGradient id="dot-gl-aurora" cx="32%" cy="26%" r="42%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.72" />
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
    </radialGradient>
  </defs>
  <circle cx="32" cy="32" r="28" fill="url(#dot-bg-aurora)" />
  <circle cx="32" cy="32" r="28" fill="url(#dot-gl-aurora)" />
  <circle cx="25" cy="30" r="2.6" fill="#ffffff" fill-opacity="0.92" />
  <circle cx="39" cy="30" r="2.6" fill="#ffffff" fill-opacity="0.92" />
  <path d="M27 38.5C28.8 40.6 35.2 40.6 37 38.5" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-opacity="0.88" />
</svg>`,
  },
  {
    id: "dot-pulse",
    nameEn: "Dot Pulse",
    nameZh: "Dot 雷达脉冲",
    accent: "#38bdf8",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <radialGradient id="dot-bg-pulse" cx="32%" cy="28%" r="75%">
      <stop offset="0%" stop-color="#a5f3fc" />
      <stop offset="45%" stop-color="#0ea5e9" />
      <stop offset="100%" stop-color="#312e81" />
    </radialGradient>
  </defs>
  <circle cx="32" cy="32" r="28" fill="url(#dot-bg-pulse)" />
  <circle cx="32" cy="32" r="20" stroke="#ffffff" stroke-opacity="0.28" stroke-width="2" />
  <circle cx="32" cy="32" r="12" stroke="#ffffff" stroke-opacity="0.48" stroke-width="2" />
  <circle cx="32" cy="32" r="5" fill="#ffffff" fill-opacity="0.95" />
</svg>`,
  },
  {
    id: "dot-scholar",
    nameEn: "Dot Scholar",
    nameZh: "Dot 学术星辰",
    accent: "#6366f1",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <radialGradient id="dot-bg-scholar" cx="32%" cy="28%" r="75%">
      <stop offset="0%" stop-color="#fde68a" />
      <stop offset="40%" stop-color="#6366f1" />
      <stop offset="100%" stop-color="#1e1b4b" />
    </radialGradient>
  </defs>
  <circle cx="32" cy="32" r="28" fill="url(#dot-bg-scholar)" />
  <circle cx="24" cy="31" r="2.5" fill="#ffffff" fill-opacity="0.95" />
  <circle cx="40" cy="31" r="2.5" fill="#ffffff" fill-opacity="0.95" />
  <circle cx="44" cy="19" r="3" fill="#fef08a" fill-opacity="0.95" />
  <path d="M27 39C29 41 35 41 37 39" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" />
</svg>`,
  },
  {
    id: "dot-amber",
    nameEn: "Dot Amber",
    nameZh: "Dot 暖阳琥珀",
    accent: "#f59e0b",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <radialGradient id="dot-bg-amber" cx="35%" cy="28%" r="72%">
      <stop offset="0%" stop-color="#fef3c7" />
      <stop offset="48%" stop-color="#f59e0b" />
      <stop offset="100%" stop-color="#b45309" />
    </radialGradient>
  </defs>
  <circle cx="32" cy="32" r="28" fill="url(#dot-bg-amber)" />
  <ellipse cx="25" cy="24" rx="9" ry="5" fill="#ffffff" fill-opacity="0.28" />
  <circle cx="25" cy="32" r="2.6" fill="#ffffff" fill-opacity="0.95" />
  <circle cx="39" cy="32" r="2.6" fill="#ffffff" fill-opacity="0.95" />
  <path d="M28 40H36" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-opacity="0.88" />
</svg>`,
  },
  {
    id: "dot-nebula",
    nameEn: "Dot Nebula",
    nameZh: "Dot 算力星云",
    accent: "#a855f7",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <radialGradient id="dot-bg-nebula" cx="30%" cy="26%" r="76%">
      <stop offset="0%" stop-color="#5eead4" />
      <stop offset="48%" stop-color="#9333ea" />
      <stop offset="100%" stop-color="#0f172a" />
    </radialGradient>
  </defs>
  <circle cx="32" cy="32" r="28" fill="url(#dot-bg-nebula)" />
  <circle cx="22" cy="24" r="2.2" fill="#ffffff" fill-opacity="0.7" />
  <circle cx="43" cy="23" r="1.8" fill="#5eead4" fill-opacity="0.9" />
  <circle cx="26" cy="33" r="2.6" fill="#ffffff" fill-opacity="0.95" />
  <circle cx="38" cy="33" r="2.6" fill="#ffffff" fill-opacity="0.95" />
</svg>`,
  },
  {
    id: "dot-sprout",
    nameEn: "Dot Sprout",
    nameZh: "Dot 晨露新芽",
    accent: "#10b981",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <radialGradient id="dot-bg-sprout" cx="34%" cy="28%" r="74%">
      <stop offset="0%" stop-color="#d9f99d" />
      <stop offset="46%" stop-color="#10b981" />
      <stop offset="100%" stop-color="#065f46" />
    </radialGradient>
  </defs>
  <circle cx="32" cy="32" r="28" fill="url(#dot-bg-sprout)" />
  <circle cx="25" cy="31" r="2.5" fill="#ffffff" fill-opacity="0.94" />
  <circle cx="39" cy="31" r="2.5" fill="#ffffff" fill-opacity="0.94" />
  <path d="M27.5 39C29.5 41.2 34.5 41.2 36.5 39" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" />
</svg>`,
  },
  {
    id: "dot-prism",
    nameEn: "Dot Prism",
    nameZh: "Dot 棱镜微光",
    accent: "#14b8a6",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <linearGradient id="dot-bg-prism" x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#99f6e4" />
      <stop offset="50%" stop-color="#14b8a6" />
      <stop offset="100%" stop-color="#4f46e5" />
    </linearGradient>
  </defs>
  <circle cx="32" cy="32" r="28" fill="url(#dot-bg-prism)" />
  <polygon points="32,16 44,36 20,36" stroke="#ffffff" stroke-opacity="0.72" stroke-width="2.2" fill="#ffffff" fill-opacity="0.16" />
  <circle cx="32" cy="30" r="3" fill="#ffffff" fill-opacity="0.95" />
</svg>`,
  },
  {
    id: "dot-rose",
    nameEn: "Dot Rose",
    nameZh: "Dot 柔粉伴侣",
    accent: "#f43f5e",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <radialGradient id="dot-bg-rose" cx="35%" cy="28%" r="72%">
      <stop offset="0%" stop-color="#ffe4e6" />
      <stop offset="48%" stop-color="#fb7185" />
      <stop offset="100%" stop-color="#be123c" />
    </radialGradient>
  </defs>
  <circle cx="32" cy="32" r="28" fill="url(#dot-bg-rose)" />
  <circle cx="25" cy="31" r="2.6" fill="#ffffff" fill-opacity="0.95" />
  <circle cx="39" cy="31" r="2.6" fill="#ffffff" fill-opacity="0.95" />
  <circle cx="20" cy="36" r="2.6" fill="#ffffff" fill-opacity="0.26" />
  <circle cx="44" cy="36" r="2.6" fill="#ffffff" fill-opacity="0.26" />
  <path d="M28 38.5C29.6 40.3 34.4 40.3 36 38.5" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" />
</svg>`,
  },
  {
    id: "dot-emerald",
    nameEn: "Dot Jade",
    nameZh: "Dot 翡翠光环",
    accent: "#059669",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <radialGradient id="dot-bg-emerald" cx="32%" cy="28%" r="75%">
      <stop offset="0%" stop-color="#a7f3d0" />
      <stop offset="48%" stop-color="#059669" />
      <stop offset="100%" stop-color="#022c22" />
    </radialGradient>
  </defs>
  <circle cx="32" cy="32" r="28" fill="url(#dot-bg-emerald)" />
  <circle cx="32" cy="32" r="17" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2" />
  <circle cx="26" cy="32" r="2.4" fill="#ffffff" />
  <circle cx="38" cy="32" r="2.4" fill="#ffffff" />
</svg>`,
  },
  {
    id: "dot-slate",
    nameEn: "Dot Slate",
    nameZh: "Dot 静谧银灰",
    accent: "#64748b",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <radialGradient id="dot-bg-slate" cx="32%" cy="26%" r="76%">
      <stop offset="0%" stop-color="#f1f5f9" />
      <stop offset="45%" stop-color="#64748b" />
      <stop offset="100%" stop-color="#0f172a" />
    </radialGradient>
  </defs>
  <circle cx="32" cy="32" r="28" fill="url(#dot-bg-slate)" />
  <circle cx="25" cy="32" r="2.5" fill="#ffffff" fill-opacity="0.95" />
  <circle cx="39" cy="32" r="2.5" fill="#ffffff" fill-opacity="0.95" />
</svg>`,
  },
];

export function resolveBotAvatar(avatarId?: string, botId?: string): BotAvatarPreset {
  if (avatarId) {
    const found = BOT_AVATAR_PRESETS.find((p) => p.id === avatarId);
    if (found) return found;
  }
  if (botId === "fleet-commander") {
    return BOT_AVATAR_PRESETS.find((p) => p.id === "dot-pulse") ?? BOT_AVATAR_PRESETS[0];
  }
  return BOT_AVATAR_PRESETS[0];
}

export function getBotAvatarSvg(avatarId?: string, botId?: string): string {
  return resolveBotAvatar(avatarId, botId).svg;
}
