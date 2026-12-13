---
name: Maple Voice
description: A warm, illustrated voice companion with blue window chrome and clear game context.
colors:
  ink: "#172f49"
  body-ink: "#2c3537"
  muted: "#526b80"
  cream: "#fffefa"
  sky: "#b8dffa"
  line: "#d3deea"
  panel-border: "#afc4db"
  green: "#23885c"
  green-dark: "#176f49"
  soft-green: "#edf4e5"
  blue: "#102f55"
  maple-leaf: "#ff9634"
  brand-gold: "#fff5d5"
  selection-gold: "#ffcf38"
  range-blue: "#3387d6"
  scope-surface: "#fff9e7"
  scope-border: "#e8c66c"
  native-blue: "#3174b5"
  native-frame: "#c9daec"
  native-selection: "#ffda57"
  white: "#ffffff"
  field: "#fffefa"
  field-border: "#8e9b91"
  focus: "#16729d"
  danger: "#a24533"
  error-text: "#843c2d"
  error-surface: "#fff0e8"
  success-text: "#305931"
  success-surface: "#eff8e6"
  audio-on-surface: "#e4f3e7"
  audio-on-border: "#83b894"
  audio-off-text: "#963326"
  audio-off-surface: "#fcebea"
  audio-off-border: "#d6a09a"
typography:
  headline:
    fontFamily: "Nunito, sans-serif"
    fontSize: "30px"
    fontWeight: 800
    lineHeight: 1.3
    letterSpacing: "-0.8px"
  title:
    fontFamily: "Nunito, sans-serif"
    fontSize: "22px"
    fontWeight: 800
    lineHeight: 1.3
    letterSpacing: "-0.4px"
  subheading:
    fontFamily: "Nunito, sans-serif"
    fontSize: "19px"
    fontWeight: 800
    lineHeight: 1.35
  body:
    fontFamily: "Nunito, sans-serif"
    fontWeight: 600
    lineHeight: 1.6
  label:
    fontFamily: "Nunito, sans-serif"
    fontSize: "12px"
    fontWeight: 800
  invitation-code:
    fontFamily: "ui-monospace, monospace"
    fontSize: "13px"
    fontWeight: 600
    letterSpacing: "1px"
  native-map-title:
    fontFamily: "Segoe UI, sans-serif"
    fontSize: "19px"
    fontWeight: 700
  native-person:
    fontFamily: "Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 700
  native-control:
    fontFamily: "Segoe UI, sans-serif"
    fontSize: "13px"
    fontWeight: 700
rounded:
  tag: "5px"
  menu-trigger: "8px"
  field: "9px"
  control: "10px"
  inset-form: "12px"
  avatar: "13px"
  context: "13px"
  panel: "18px"
  header: "18px"
  circle: "50%"
spacing:
  tight: "6px"
  control-gap: "8px"
  item-gap: "10px"
  small: "12px"
  medium: "16px"
  column-stack: "14px"
  panel: "20px"
  social-panel: "22px"
components:
  button-primary:
    backgroundColor: "{colors.green}"
    textColor: "{colors.white}"
    rounded: "{rounded.control}"
    padding: "9px 16px"
  button-primary-hover:
    backgroundColor: "{colors.green-dark}"
  button-secondary:
    backgroundColor: "{colors.soft-green}"
    textColor: "{colors.green-dark}"
    rounded: "{rounded.control}"
    padding: "9px 16px"
  button-subtle:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "9px 16px"
  button-leave:
    backgroundColor: "#f9eee5"
    textColor: "#90492e"
    rounded: "{rounded.control}"
    width: "100%"
    padding: "9px 16px"
  field:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "11px 12px"
    width: "100%"
  mode-navigation:
    backgroundColor: "{colors.blue}"
    padding: "10px 24px"
  mode-navigation-selected:
    backgroundColor: "linear-gradient(#42618a, #2b4a73)"
    textColor: "{colors.white}"
    rounded: "{rounded.inset-form}"
    padding: "9px 16px"
    height: "46px"
  role-tag:
    backgroundColor: "#edf1e5"
    textColor: "#526b46"
    rounded: "{rounded.tag}"
    padding: "4px 7px"
  panel:
    backgroundColor: "{colors.cream}"
    rounded: "{rounded.panel}"
  room-option:
    backgroundColor: "#fafbf3"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "16px"
    width: "100%"
  room-option-selected:
    backgroundColor: "#edf4e2"
  voice-control-active:
    backgroundColor: "#e2f2e5"
    textColor: "#254d2b"
    rounded: "11px"
    height: "76px"
  world-channel-summary:
    backgroundColor: "{colors.scope-surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.context}"
    padding: "13px 15px"
  native-tab-selected:
    backgroundColor: "{colors.native-selection}"
    textColor: "#1e3046"
    height: "34px"
---

# Design System: Maple Voice

## Overview

**Creative North Star: "A familiar place between adventures"**

Maple Voice uses warm cream panels against an illustrated blue sky, navy window chrome, rounded lettering, and small orange maple accents. This language follows the supplied website and native overlay mockups and the durable brand commitments in PRODUCT.md. Its atmosphere is friendly and lightly fantastical; its controls remain legible and familiar, with green reserved for affirmative actions and gold for navigation selection.

The illustration lives behind the interface and in a shallow sky banner. Solid panels protect reading and interaction, while the spacious landscape gives dense lists and everyday forms a gentle setting. The native companion translates the same identity into a compact blue double frame, gold-selected tabs, and aligned rows rather than repeating the website's landscape.

**Key Characteristics:**

- Cream surfaces and blue borders over a powder-blue illustrated landscape.
- Rounded Nunito typography on the web; clear Segoe UI lettering in the native overlay.
- Navy chrome and gold navigation selection, green actions, and small orange identity details.
- Explicit location and connection wording, labeled audio controls, and truthful empty lists.

This document merges the retained identity with the reference-led companion repair. Web source is `apps/web/src/styles.css`, followed by the authoritative overrides in `apps/web/src/companion.css` (import order in `main.tsx`), plus `App.tsx`, `MapCapturePanel.tsx`, and `MapleLeaf.tsx`. Native source is `external/mpl-ocr/crates/mapleocr-overlay/src/overlay_ui.rs` and `main.rs`. Supplied mockups pin the visual language; they are not shipping images. The route's task strategy remains in `.impeccable/surfaces/home.md`.

The shipping decorative raster is `apps/web/public/maple-meadow.webp`, generated for this app. Its exact generation prompt and creation timestamp are retained in `apps/web/public/maple-meadow.webp.json` (`2026-12-11T05:09:11.525Z`). It describes an original painted fantasy landscape with a clear sky center, orange leaves, a meadow, and small edge details; it explicitly excludes text, logos, copied assets, and recognizable game characters. The CSS applies it as a fixed, center-bottom, cover background with a solid sky fallback and reuses it beneath the sky-banner gradient. No new shipping raster was added for this repair. The small maple brand mark is an authored vector; other web UI icons use Lucide React, and native icons are painted geometry. These are not extracted game artwork.

The repair is represented by `.impeccable/review/desktop.png`, `mobile.png`, `user-1366.png`, `overlay.png`, and `overlay-minimized.png`. The three- and six-person native review images are explicitly synthetic UI fixtures, including their sample volume values; they are not evidence of live participants or a voice session. Those images document particular rendered states, not every possible interaction or an independent accessibility certification. Native controls are custom painted and hit-tested; this document makes no claim that they expose the web's native-control semantics or screen-reader support.

## Colors

The palette pairs cool blue surroundings and navy chrome with warm ivory surfaces, amber context, and restrained botanical green.

### Primary

- **Forest Green** (`green`): main calls to action, confirmation cues, checkboxes, and text selection caret.
- **Deep Forest** (`green-dark`): primary-button hover and selected or secondary action text.
- **Young Leaf** (`soft-green`): secondary actions that support the main task without claiming equal weight.

### Secondary

- **Evening Blue** (`blue`): navy chrome; the web header adds a subtle blue gradient.
- **Open Sky** (`sky`): the page fallback beneath and beyond the decorative landscape.
- **Range Blue** (`range-blue`): web volume sliders; controls remain distinct from green joining actions.
- **Companion Blue** (`native-blue`) and **Frame Blue** (`native-frame`): the native title bar and double window frame.

### Tertiary

- **Maple Leaf** (`maple-leaf`) and **Warm Brand Cream** (`brand-gold`): the leaf mark and second word of the brand. These are small identity accents.
- **Selection Gold** (`selection-gold`, `native-selection`): the web navigation underline and native selected-tab fill, respectively.
- **Amber Context** (`scope-surface`, `scope-border`): World/Channel summary and editing surface; distinct from the green confirmed-location card.

### Neutral

- **Navy Ink** (`ink`) and **Body Ink** (`body-ink`): control text and inherited default body text.
- **Quiet Slate** (`muted`): explanations, secondary person information, and hints.
- **Warm Cream** (`cream`): the persistent panel and neutral-button surface.
- **Ivory Field** (`field`) with **Field Border** (`field-border`): readable inputs and selects.
- **Quiet Divider** (`line`) and **Panel Border** (`panel-border`): internal separation and panel edges.

### Functional colors

Focus uses the blue `focus` token. Error and success notices use their own text/surface pairs, accompanied by explicit wording. Destructive action labels use `danger`. The CSS contains additional local status and selected-state colors; their complete component treatments are preserved in the sidecar snippets rather than promoted into a larger invented palette.

The sidecar's eight-step OKLCH ramps are generated inspection aids. They are not additional implemented CSS tokens.

**The State Has Words Rule.** Pair color with a label, icon, underline, or border: connection status, selected modes, microphone state, and notices must remain understandable without color alone.

## Typography

**Web Display and Body Font:** Nunito, with the generic sans-serif fallback. The app self-hosts the Latin 400, 600, 700, and 800 faces through `@fontsource/nunito`; font synthesis is disabled. Other scripts use fallback coverage. There is no separate web display face.

**Native Font:** Segoe UI, rendered through GDI with ClearType quality. Native map titles use 19px, person names 15px, tab labels 14px, and audio labels 13px; emphasized text uses weight 700 rather than the web's 800.

**Code Font:** the system monospace stack is reserved for generated invitation codes.

The rounded letterforms provide warmth while heavy headings and button labels make the task hierarchy easy to scan. The default weight is 600, headings and buttons use 800, connection labels use 700, and placeholders use 400. Type sizes are selected for their component roles rather than a strict mathematical ratio.

### Hierarchy

- **Headline:** the frontmatter headline role is the Map Voice sky-banner title. It becomes 27px at 800px and remains 27px on phones. Other social headings retain their component-specific scale.
- **Title:** the title role is the base section heading. Voice status uses 20px, Quick actions and Your info use 18px, and the Map page invitation heading uses 15px.
- **Subheading:** the base subheading role supports room and empty states. Welcome messages use 23px, rising to 25px on large screens and falling to 21px on phones.
- **Body:** paragraphs use the body line height. Supporting descriptions commonly use 13–15px; empty-state paragraphs have explicit widths of roughly 270–350px to keep them readable.
- **Label:** field labels and helper actions use the label role. Supplementary status text uses 11–12px; role badges use 10px.
- **Numbers:** the volume output uses tabular figures and a reserved width so the slider does not shift as its value changes.

Headings use balanced wrapping. Person and room names wrap anywhere when needed; the compact account button truncates its label with an ellipsis. Do not copy its truncation behavior into primary person lists.

## Layout

The main web shell is centered, capped at 1440px, and padded 18px 34px 32px on desktop. The workspace uses `minmax(0, 1.8fr) minmax(320px, .94fr)` with an 18px gap. Panels align at the top. General social panels retain a 560px minimum height; the Map page removes it so the compact empty player list does not create a large blank panel. Social content uses 22px padding; the Map body uses 12px 18px 0, and Voice status uses 20px. The right column stacks with a 14px gap. These are implemented values, not CSS custom properties.

| Width | Implemented behavior |
| --- | --- |
| 1600px and wider | Shell top padding becomes 22px and workspace gap 20px; the Map panel remains content-sized. |
| 1100px and below | Shell padding becomes 16px 22px 30px; columns use `minmax(0, 1.5fr) minmax(280px, 1fr)` with a 16px gap. Brand, navigation, context gaps, and participant sliders tighten. The location's supplementary online count is hidden. |
| 800px and below | The workspace becomes one column. Navigation wraps onto the second header row. Supporting panels form a two-column grid with a 14px gap; the Map page voice panel spans two rows. Invitation input and action stack, and the footer stacks. |
| 520px and below | Supporting panels become a vertical flex stack. Invitation input and action return to a single row. Shell padding becomes 12px 12px 24px. The World/Channel Apply action spans both field columns; Map body padding becomes 10px 12px 0 and voice padding becomes 18px. |

The body currently has a minimum width of 340px. Do not claim support below that boundary. All four primary modes stay together in the header navigation. Flexible field rows use `min-width: 0`; people and room content wrap rather than imposing a wider panel. Panels retain visible overflow so their anchored menus can extend beyond panel boundaries.

The Map page has one main title inside a shallow sky banner. Its amber World/Channel summary precedes the full-width detected-location card, connection action, closed Detection settings disclosure, and compact player list. Voice status, Quick actions, Your info, and the retained invitation form occupy the supporting column and follow that order when stacked. The small italic tagline sits below the navy header rather than inside it.

The native companion is 480px wide. Its ordinary height is 268px for up to two visible rows, adding 44px per extra row through six rows (444px maximum). Rows begin at y=170 and tabs at y=120; the same geometry owns painting and hit testing. The compact bar is 480×48px with a visible + restore control. The − button collapses to this bar; × closes the overlay window. Clicking the Maple Voice notification-area icon restores the expanded window. Optional diagnostic mode has separate height handling.

Spacing favors small 6–12px relationships inside controls, 16–28px separation around groups and panel content, and larger empty-state breathing room. There is no global spacing utility system or strict single-unit grid in the source.

## Elevation & Depth

Solid cream surfaces, blue borders, and restrained shadows separate controls from the illustrated background. The navy header and large Map audio controls use shallow enamel-like gradients; native depth comes from the double blue frame and small white highlights. Menus are stronger than resting panels. The interface does not use blurred glass or animated elevation.

### Shadow Vocabulary

- **Panel:** `0 5px 16px #17396020, 0 1px 3px #17396016`, sourced from the final `--shadow` override.
- **Brand bar:** `inset 0 1px #6586a480, 0 5px 16px #183d6429`.
- **Neutral button hover:** `0 3px 8px #2b3f3112`.
- **Primary button:** `inset 0 1px #ffffff20`; hover becomes `0 3px 8px #29482b22`.
- **Open person menu:** `0 6px 20px #26351d25`, with stacking level 10.

The active web mode's 3px gold bottom border communicates selection rather than physical depth. Web keyboard focus is a separate 3px blue outline with a 3px offset. Native painted highlights are not CSS shadows or web focus indicators.

## Shapes

Large web panels and headers use softly rounded corners (18px); standard controls use smaller rounded rectangles (10px), fields 9px, top navigation 12px, and context/location cards 13px. Borders are generally 1px. The Map audio tiles use 11px corners. Native windows use nested rounded frames and compact rectangular tabs, with blue-gray outlines and a gold selected fill.

Initial avatars are rounded squares. Presence markers and voice empty-state rings are circles. The welcome illustration support uses a deliberately irregular rounded shape (`42% 52% 43% 55%`) with a small overlapping leaf badge; this is a localized empty-state motif rather than a general card shape.

Native text is single-line and ellipsized to its painted bounds; preserve the row's trailing controls when names are long.

## Components

### Buttons

Buttons are compact and friendly, with heavy labels and small icon gaps. Standard web controls have a 42px minimum height and 9px 16px padding. General compact controls use 37px minimum height, 7px 12px padding, and 13px text. The Map page specializes these: connection controls are 34px, context Change 33px (31px on phones), sign-in 35px, and join/leave voice 37px. Large microphone and deafen tiles are 76px high; these component values replace any universal minimum-height claim.

Primary actions use forest green with white text and deepen on hover. Secondary actions use a pale green surface. Subtle controls have transparent surfaces and borders. The header's sign-in/account action uses a muted blue surface and light text. Leaving voice uses a warm pale surface with brown-red text and border. Neutral and secondary buttons share the pale neutral hover treatment in the source.

All buttons dim to 0.48 opacity and use a not-allowed cursor when disabled. Hover rules exclude disabled controls. Background and shadow transitions last 0.16s; a press moves a web button down 1px with a small inset shadow (100ms). Native buttons use the same 1px depressed treatment while the pointer is held, clearing on release/cancel. Reduced-motion preference removes transitions, animations, and smooth scrolling.

### Inputs / Fields

Native inputs and selects have a 46px minimum height, clear visible labels, ivory surfaces, and quiet green-gray borders. Focus uses the shared outline; `:user-invalid` changes the input border to red. Browser-native required, minimum, and maximum constraints remain active. Placeholder text is supplementary rather than the label.

Invitation codes disable auto-capitalization, autocorrection, and spellcheck. Browser-native range controls use blue accent color, a visible label, and a numeric volume output. The Map context fields use a 43px minimum height; the compact invitation field uses 37px. Device settings disclose their availability through explanatory text and disabled selects while disconnected.

### Navigation

Map Voice, Friends, Party, and Guild are native web buttons inside the sole primary navigation region in the navy header. The current mode exposes `aria-current="page"` and combines a lighter blue gradient, white text, gold icon, and gold bottom border. Navigation moves to the second header row at 800px. Friends subnavigation retains `aria-pressed` with a text and bottom-border change. These controls are not implemented as ARIA tabs and should not be documented as such. Native companion tabs share the same four modes, with gold filling the selected tab; they use custom painting and hit testing.

### Cards / Containers

Panels use a cream surface, a blue border, and the panel shadow. The social panel combines flexible content with a lightly tinted footnote strip; mode navigation is in the header. Create forms and invitation results retain smaller tinted inset containers. Room options remain full-width, left-aligned buttons with an 80px minimum height; selection changes both surface and border.

### Map context and location

The amber context card shows World and Channel as a summary with Change. Editing uses required dropdowns: Windia or Zenith, and CH 1–40 inclusive. Draft values commit together on Apply. Your info has a Change button beside both World and Channel and opens this same editor. Automatic map-room selection waits for a valid world/channel; map recognition itself remains independent. The location card is full width: a map icon, explicit detection state, map name, and region/world/channel line. Confirmed location uses pale green; stale location explicitly identifies the previous reading and paused switching. Detection settings contains manual entry, test tone, and developer diagnostics.

### People, role tags, and menus

Person rows pair initials, wrapping text, and trailing actions with a fine divider. Initials are decorative (`aria-hidden`) because the adjacent name is the readable identity. Online presence uses a small bordered dot. Role tags are small, softly rounded labels, while the owner crown supplies a supplementary cue.

Per-person actions use native `details`/`summary` disclosures with accessible names. Menus open below and to the right of their trigger, use a minimum width of 190px, and retain visible focus treatment. They are inline disclosures rather than modal dialogs.

### Voice controls and status

The voice panel explicitly names disconnected, connecting, reconnecting, and connected states. Joining starts with the microphone muted. Both overlays receive the controller's joining state before RTC finishes. The native Join voice action sits beside the local character name and changes immediately to Joining… with duplicate submissions disabled. Mic and sound controls show their current state: Muted is red with a crossed icon; Unmuted is green with an uncrossed icon. On the web `aria-pressed` means muted for both toggles, while accessible names/tooltips describe the action. Both controls are disabled until connected. Visited Map Voice rooms are not listed as saved private rooms; Party/Guild lists remain unchanged.

On the Map page, Voice status uses large stacked icon-and-text microphone/deafen tiles, a separate connection label, and a compact join/leave action. The player list lives in the left Map panel and reports the actual voice participant count; disconnected states show a compact explanatory empty state rather than invented people. Quick actions uses three equal tiles. Your info retains a compact definition list and the invitation form remains a separate panel.

The local person's row uses a microphone-on or microphone-off icon that matches the actual mute state, with an accessible image label. Person text distinguishes muted, speaking, and listening states; a speaking avatar receives a 2px green outline. Other participants have volume and local mute controls, while Map rows use aligned inline controls. Audio device expansion uses `aria-expanded` and native selects.

### Native companion

The blue title strip contains the maple mark, title, connection dot and separate minimize/close controls. Microphone and headphones controls sit at the right of the map context inset, as in the supplied mockup. There is no separate bottom audio toolbar. The local participant row retains its microphone-state indicator and You badge. Participant, friend and room lists share 44px spacing; remote rows align volume, mute and block controls. Volume position reflects the transmitted per-person value. Audio controls are disabled when voice is disconnected. The compact + restores the frame. The × action closes the window while the notification-area icon keeps it recoverable; it leaves voice running.

### Notices, empty states, and accessibility

Success and error messages use explicit text, an icon, and a named dismissal control. Success notices dismiss automatically after four seconds; actionable errors remain dismissible by the user. The feedback region uses `aria-live="polite"`; errors also use `role="alert"`. Empty states explain the next action instead of presenting blank panels. Profile editing and creation forms are inline sections, not custom focus-trapping overlays.

Browser-native buttons, forms, labels, ranges, and disclosures provide the web keyboard foundation. Web buttons, links, inputs, selects, and summary elements share visible keyboard focus. Some supplementary controls are smaller than 44px; the implemented compact sizes are recorded above, and this document does not imply a universal 44px target policy. Historical detector or Axe results do not certify the revised page or the custom-painted native overlay; current accessibility claims must be tied to fresh, scoped evidence.

## Do's and Don'ts

### Do:

- **Do** keep reading and interaction on solid cream surfaces over the landscape.
- **Do** use the established green action hierarchy and blue keyboard-focus outline.
- **Do** use navy chrome and gold selection consistently across the website and native companion.
- **Do** keep committed World/Channel context distinct from draft edits and confirmed map detection.
- **Do** preserve native controls, explicit labels, and text alongside status colors.
- **Do** let person and room names wrap while keeping trailing controls usable.
- **Do** retain the exact prompt or origin beside every shipping raster.
- **Do** keep decorative fantasy details at the edges and away from dense task content.

### Don't:

- **Don't** claim that an illustrated backdrop or Lucide icon is an official game asset.
- **Don't** replace clear text labels with color or icons alone.
- **Don't** add a second display typeface or enlarge routine controls into promotional content.
- **Don't** describe selected mode buttons as ARIA tabs without implementing tab behavior.
- **Don't** assume layouts below the implemented 340px minimum or universal 44px controls are already supported.
- **Don't** turn the background illustration into a substitute for readable empty states and actionable forms.
- **Don't** duplicate the primary mode navigation or replace a truthful empty player list with sample participants.
- **Don't** treat native painted controls as browser-native controls or imply accessibility certification from screenshots.
