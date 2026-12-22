// The Arbux font files, as bytes, from esbuild.config.mjs's arbuxFonts plug-in (packages/obsidian/fonts).
declare module 'thoughtknot:arbux-fonts' {
  export function arbuxFonts(): { sans: Uint8Array; sansItalic: Uint8Array; mono: Uint8Array };
}
