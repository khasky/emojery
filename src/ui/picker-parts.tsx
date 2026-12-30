// SPDX-License-Identifier: GPL-3.0-or-later
//
// Presentational pieces of the picker, kept out of picker.tsx so that file
// holds the state machine and layout composition rather than every button's
// markup. Each part here takes plain data plus callbacks.
import type { ComponentChild, ComponentChildren, Ref } from "preact";
import {
  BREAKDOWN_COUNT_CLASS,
  BREAKDOWN_LABEL_CLASS,
  BREAKDOWN_LIST_CLASS,
  BREAKDOWN_MORE_CLASS,
  BREAKDOWN_ROW_CLASS,
  CAT_BAR_CLASS,
  CAT_BTN_CLASS,
  CAT_ICON_CLASS,
  CAT_UNDERLINE_CLASS,
  CATEGORY_ATTR,
  COUNTER_CLASS,
  COUNTER_EMOJIS_CLASS,
  COUNTER_TOTAL_CLASS,
  GATE_BODY_CLASS,
  GATE_BTN_CLASS,
  GATE_CANCEL_CLASS,
  GATE_CLASS,
  GATE_EMOJI_CLASS,
  GATE_SIGNIN_CLASS,
  GATE_TITLE_CLASS,
  GRID_CLASS,
  GRID_ITEM_CLASS,
  RING_CLASS,
  SECTION_HEAD_CLASS,
  SECTION_HEAD_ROW_CLASS,
  TRIGGER_CLASS,
  TRIGGER_ICON_CLASS,
} from "../shared/dom";
import { getEmojiLabel } from "../shared/emoji-meta";
import { t } from "../shared/i18n";
import type { Reaction } from "../shared/reactions";
import { CATEGORIES } from "../shared/reactions";
import { EmojiImg } from "./emoji-img";
import { formatCount } from "./picker-counts";

// tabIndex -1: the grid is one roving Tab stop, not one per emoji (useGridRovingFocus promotes
// exactly one item to tabIndex 0; Arrow keys do the rest).
export const EmojiButton = ({ emoji, selected, onPick, onKeyDown }: { emoji: string; selected: boolean; onPick: (emoji: Reaction, ev?: MouseEvent) => void; onKeyDown: (e: KeyboardEvent) => void }) => {
  const label = getEmojiLabel(emoji);
  return (
    <button class={GRID_ITEM_CLASS} type="button" tabIndex={-1} aria-pressed={selected} data-selected={selected} title={label} aria-label={label} onClick={(ev: MouseEvent) => onPick(emoji, ev)} onKeyDown={onKeyDown}>
      <EmojiImg emoji={emoji} />
    </button>
  );
};

// One titled block of the emoji grid (Recently used, Popular, or a category).
//
// A labelled `role="group"`, not a bare <section>: an unnamed <section> carries no role at all,
// so a screen reader read the whole palette as one flat run with no idea which block it was in.
// `role="group"` + aria-labelledby names each block without making it a landmark (a NAMED
// <section> would, one landmark per category).
//
// The buttons stay <button aria-pressed> rather than becoming a role="grid"/"gridcell" tree:
// the visual grid is a flat CSS `repeat(6, 1fr)` with no per-row element the grid role
// requires. Arrow-key movement is a roving tabindex over the buttons (see useGridRovingFocus).
export const EmojiSection = ({
  headingId,
  heading,
  action,
  categoryIndex,
  children,
}: {
  headingId: string;
  heading: string;
  action?: ComponentChild;
  // Index into CATEGORIES, read by the popover's scroll-spy to color the nav icons.
  categoryIndex?: number;
  children: ComponentChildren;
}) => (
  // biome-ignore lint/a11y/useSemanticElements: a fieldset would drag form semantics/styling into the shadow-DOM picker; role="group" on a section is intentional (and keeps it off the landmark list)
  <section role="group" aria-labelledby={headingId} {...(categoryIndex === undefined ? {} : { [CATEGORY_ATTR]: categoryIndex })}>
    <div class={`${SECTION_HEAD_CLASS}${action ? ` ${SECTION_HEAD_ROW_CLASS}` : ""}`} id={headingId}>
      {action ? <span>{heading}</span> : heading}
      {action}
    </div>
    <div class={GRID_CLASS}>{children}</div>
  </section>
);

// Single merged trigger: counter style when reactions exist, a compact emoji-icon button
// when not; the user's own reaction is emphasised in the counter trio via the data attr.
export const PickerTrigger = ({
  triggerRef,
  mine,
  total,
  topReactions,
  open,
  onPointer,
  onClick,
  onKeyDown,
}: {
  triggerRef: Ref<HTMLButtonElement>;
  mine: Reaction | null;
  total: number;
  topReactions: [Reaction, number | undefined][];
  open: boolean;
  onPointer: (e: MouseEvent | PointerEvent) => void;
  onClick: (e: MouseEvent) => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) => {
  const shared = {
    ref: triggerRef,
    type: "button" as const,
    "data-active": mine !== null,
    onPointerDown: onPointer,
    onMouseDown: onPointer,
    onClick,
    onKeyDown,
    "aria-haspopup": "dialog" as const,
    "aria-expanded": open,
  };
  if (total > 0) {
    const [first, count] = topReactions[0] ?? [];
    const totalText = formatCount(total);
    const leadingText = count ? formatCount(count) : totalText;
    const distinct = leadingText !== totalText;
    return (
      <button {...shared} class={COUNTER_CLASS} aria-label={t("pickerReactionsAria", String(total))} aria-description={first && distinct ? `${getEmojiLabel(first)}: ${count}` : undefined}>
        <span class={COUNTER_EMOJIS_CLASS} aria-hidden="true">
          {topReactions.map(([r]) => (
            <span key={r} data-mine={mine === r}>
              <EmojiImg emoji={r} />
            </span>
          ))}
          <GradientRing />
        </span>
        <span class={COUNTER_TOTAL_CLASS} aria-live="polite">
          {distinct && topReactions.length > 1 && <span data-trio="true">{totalText}</span>}
          <span>
            {leadingText}
            {distinct && (
              <>
                {" "}
                <span>({totalText})</span>
              </>
            )}
          </span>
        </span>
        <GradientRing />
      </button>
    );
  }
  return (
    <button {...shared} class={TRIGGER_CLASS} aria-label={mine ? t("pickerYourReaction", getEmojiLabel(mine)) : t("pickerAddReaction")}>
      <span class={TRIGGER_ICON_CLASS} aria-hidden="true">
        <EmojiImg emoji={mine ?? "🙂"} />
        <GradientRing />
      </span>
      <GradientRing />
    </button>
  );
};

// Decorative gradient border (picker.css `.khasky-emojery-ring`). Rendered on both the
// button and its icon; CSS shows whichever one the current trigger form uses. An element
// rather than a pseudo-element so the spin can rotate a layer inside the static mask, which
// keeps the animation on the compositor. Always LAST in its parent: the counter's emoji
// stack is styled through `> span:first-child` / `> span:nth-child(n + 2)`, which a leading
// child would shift.
const GradientRing = () => <i class={RING_CLASS} aria-hidden="true" />;

// Per-reaction totals above the grid, so users land on existing social signal
// before the act of contributing. Paginated by the caller (see BREAKDOWN_INITIAL).
export const ReactionBreakdown = ({ entries, mine, showToggle, expanded, onToggle, onPick }: { entries: [string, number | undefined][]; mine: Reaction | null; showToggle: boolean; expanded: boolean; onToggle: () => void; onPick: (emoji: Reaction, ev?: MouseEvent) => void }) => (
  <div class={BREAKDOWN_LIST_CLASS}>
    {entries.map(([r, n]) => {
      const label = getEmojiLabel(r);
      return (
        // The label includes the visible count - an aria-label alone would hide
        // the per-reaction totals from screen readers entirely.
        <button class={BREAKDOWN_ROW_CLASS} key={r} type="button" data-selected={mine === r} aria-label={`${t("pickerReactWith", label)}, ${formatCount(n ?? 0)}`} onClick={(ev: MouseEvent) => onPick(r, ev)}>
          <span aria-hidden="true">
            <EmojiImg emoji={r} />
          </span>
          <span class={BREAKDOWN_LABEL_CLASS} title={label}>
            {label}
          </span>
          <span class={BREAKDOWN_COUNT_CLASS}>{formatCount(n ?? 0)}</span>
        </button>
      );
    })}
    {showToggle && (
      <button class={BREAKDOWN_MORE_CLASS} type="button" onClick={onToggle}>
        {expanded ? t("pickerShowLess") : t("pickerShowMore")}
      </button>
    )}
  </div>
);

// Category shortcuts under the search box: each icon stays grayscale until its section
// scrolls into view, then fades to color in step with the scroll (`intensity` comes
// from the picker's scroll-spy); an accent underline fades in on the same signal.
export const CategoryBar = ({ intensity, onSelect }: { intensity: number[]; onSelect: (index: number) => void }) => (
  // biome-ignore lint/a11y/useSemanticElements: a fieldset would drag form semantics/styling into the shadow-DOM picker; role="group" on a div is intentional
  <div class={CAT_BAR_CLASS} role="group" aria-label={t("pickerCategoriesAria")}>
    {CATEGORIES.map((cat, i) => {
      const on = intensity[i] ?? 0;
      const label = t(cat.nameKey);
      return (
        <button key={cat.nameKey} type="button" class={CAT_BTN_CLASS} title={label} aria-label={label} onClick={() => onSelect(i)} style={{ filter: `grayscale(${1 - on})` }}>
          <span class={CAT_ICON_CLASS} aria-hidden="true">
            <EmojiImg emoji={cat.icon} />
          </span>
          <span class={CAT_UNDERLINE_CLASS} aria-hidden="true" style={{ opacity: on }} />
        </button>
      );
    })}
  </div>
);

// Shown after a signed-out user has already chosen a reaction: it carries that emoji and
// asks for the identity the pick needs. The auth tab opens only from the button here,
// never from the trigger click or the emoji click that led to it - and only on a trusted
// gesture (see handlePick), so a synthetic click cannot open a tab.
export const SignInGate = ({ reaction, signInRef, onSignIn, onCancel }: { reaction: Reaction; signInRef: Ref<HTMLButtonElement>; onSignIn: () => void; onCancel: () => void }) => (
  <div class={GATE_CLASS}>
    <span class={GATE_EMOJI_CLASS} aria-hidden="true">
      <EmojiImg emoji={reaction} />
    </span>
    <p class={GATE_TITLE_CLASS}>{t("gateTitle")}</p>
    <p class={GATE_BODY_CLASS}>{t("gateBody")}</p>
    <button
      ref={signInRef}
      type="button"
      class={`${GATE_BTN_CLASS} ${GATE_SIGNIN_CLASS}`}
      onClick={(e: MouseEvent) => {
        if (!e.isTrusted) return;
        onSignIn();
      }}
    >
      {t("gateSignInBtn")}
    </button>
    <button type="button" class={`${GATE_BTN_CLASS} ${GATE_CANCEL_CLASS}`} onClick={onCancel}>
      {t("cancelBtn")}
    </button>
  </div>
);
