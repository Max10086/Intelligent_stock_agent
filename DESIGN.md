---
name: Trade Alpha
description: Cupertino Spatial Glass & Anodized Aluminum — calm, high-density institutional 13F equity research workspace
colors:
  canvas: "#F5F5F7"
  surface: "#FFFFFF"
  glass: "rgba(255, 255, 255, 0.84)"
  border: "rgba(15, 23, 42, 0.08)"
  border-strong: "rgba(15, 23, 42, 0.14)"
  ink: "#1D1D1F"
  muted: "#6E6E73"
  subtle: "#86868B"
  accent: "#0066CC"
  accent-soft: "#EBF3FF"
  success: "#0E9F6E"
  success-soft: "#E8F7F0"
  danger: "#D93025"
  danger-soft: "#FDECEB"
  warning: "#B45309"
  warning-soft: "#FEF4E6"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Display, PingFang SC, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Display, PingFang SC, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  md: "12px"
  lg: "16px"
  pill: "9999px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "20px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.surface}"
    rounded: "{rounded.md}"
    padding: "10px 16px"
  pill-active:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
  surface-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "20px"
---

## Overview

Trade Alpha uses a **Cupertino Spatial Glass & Anodized Aluminum** design system tailored for high-frequency, high-density institutional 13F equity research across English and Simplified Chinese. Calm light silver-white surfaces replace dark bordered card clutter so tabular financial data, replicability scores, and quarterly position shifts remain legible for hours.

## Colors

- **Ground & Surfaces**: Anodized cool silver (`#F5F5F7`) carries floating frosted-glass navigation (`rgba(255,255,255,0.84)` with `20px` backdrop blur) and matte pure-white data surfaces (`#FFFFFF`).
- **Typography Ink**: Near-black carbon (`#1D1D1F`) for primary values and headings, muted titanium (`#6E6E73`) for labels, and subtle slate (`#86868B`) for secondary metadata.
- **Single Brand Accent**: Apple blue (`#0066CC`) with soft tint (`#EBF3FF`) is reserved strictly for active navigation, selected rows, focus rings, and primary CTAs.
- **Directional & Replicability Semantics**: Emerald (`#0E9F6E` / `#E8F7F0`) for buys, adds, and in-cost-zone opportunities (`≥75`); crimson (`#D93025` / `#FDECEB`) for trims, exits, and exit alerts; amber (`#B45309` / `#FEF4E6`) for stretched valuations and deep-drawdown warnings.

## Typography

- Uses the native Apple / CJK system sans stack (`SF Pro`, `PingFang SC`) for zero-latency legibility across bilingual Chinese and English data tables.
- All prices, AUM figures, percentages, share counts, and scores enforce `font-variant-numeric: tabular-nums`.

## Layout

- **Desktop (`≥1280px`)**: Fixed `64px` frosted left icon rail (`信号` / `机构` / `反查` / `观察池` / `AI投研`), slim sticky frosted top bar with `⌘K` Spotlight search, and master-detail content grids with persistent `380px` right-hand inspectors.
- **Compact (`768px–1279px`)**: Left icon rail persists while inspectors stack cleanly below the main feed.
- **Mobile (`<768px`)**: Left icon rail converts to a fixed bottom frosted tab bar; wide tables scroll horizontally cleanly.

## Elevation & Depth

- Subtle diffused elevation (`0 4px 20px rgba(15, 23, 42, 0.04)` on glass chrome, `0 2px 12px rgba(15, 23, 42, 0.03)` on data surfaces) paired with `1px solid rgba(15, 23, 42, 0.08)` hairlines. No heavy drop shadows or colored neon halos.

## Shapes

- Consistent `16px` (`rounded-2xl`) outer containers, `12px` (`rounded-xl`) controls/inputs, and `9999px` (`rounded-full`) semantic status badges and filter chips.

## Components

- **AppShellSidebar**: 64px frosted vertical icon rail on desktop + bottom tab bar on mobile, with live Watchpool badge and account popover.
- **ReplicabilityGauge**: Semicircular SVG arc gauge paired with tier pill and transparent 4-factor breakdown.
- **CommandSpotlightModal**: Global `⌘K` quick switcher bridging ticker institutional lookup, institution profiles, and AI research.
- **AI Research 5-in-1 Segmented Bar**: Consolidates Single, Batch, Conclusions, Compare, and Admin Gainers inside one clean capsule switcher.

## Do's and Don'ts

- **Do** use consistent stroke SVG icons and strict `tabular-nums` alignment on all numeric columns.
- **Do** label every institutional cost figure as estimated (`估算`) and surface deep-drawdown warnings when price falls more than 25% below estimated cost.
- **Don't** mix multiple saturated navigation accent colors or wrap every KPI in heavy dark bordered boxes.
- **Don't** use Unicode emojis as UI icons or add kickers/eyebrows above section headings.
