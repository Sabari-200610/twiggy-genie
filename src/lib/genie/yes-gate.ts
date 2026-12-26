import { DomainError, HIGH_VALUE_THRESHOLD_RUPEES } from "@/lib/domain";

const AFFIRMATIVE_REGEX =
  /^(yes|yeah|yep|yup|sure|ok|okay|confirm|confirmed|go ahead|place it|place the order|order it|do it|proceed|haan|ha|yes,?\s*please|yes,?\s*place\s*(?:the\s*)?order|yes,?\s*confirm)[\s.!]*$/i;

const NEGATIVE_OR_HESITATION_REGEX =
  /\b(no|nope|nah|cancel|stop|wait|hold on|don't|dont|not yet|change|swap|instead)\b/i;

export function isClearAffirmative(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (NEGATIVE_OR_HESITATION_REGEX.test(trimmed)) return false;
  return AFFIRMATIVE_REGEX.test(trimmed);
}

export interface YesGateInput {
  latestUserMessage: string;
  currentTurnIndex: number;
  previewTurnIndex: number | null;
  previewCartHash: string | null;
  currentCartHash: string;
  previewTotal?: number;
  highValueWarnedTurnIndex?: number | null;
}

/**
 * Enforces in server code that Genie cannot call place_order unless:
 * 1. preview_order happened in an earlier turn (previewTurnIndex < currentTurnIndex)
 * 2. The latest user message is a clear affirmative ("yes", "confirm", etc.)
 * 3. The cart has not changed since that preview
 * 4. For orders > ₹2,000, the second preview (after the high-value warning) also happened in an earlier turn
 */
export function assertYesGate(input: YesGateInput): void {
  if (input.previewTurnIndex === null) {
    throw new DomainError(
      "USER_CONFIRMATION_REQUIRED",
      "Cannot place order without a prior cart preview and user confirmation.",
      "Call preview_order first, show the summary to the user, and wait for their 'yes'.",
      400
    );
  }

  if (input.previewTurnIndex >= input.currentTurnIndex) {
    throw new DomainError(
      "SAME_TURN_CONFIRMATION",
      "Cannot call preview_order and place_order in the same turn.",
      "Show the preview summary to the user and wait for them to reply 'yes' in the next turn.",
      400
    );
  }

  if (input.previewTurnIndex !== input.currentTurnIndex - 1) {
    throw new DomainError(
      "USER_CONFIRMATION_REQUIRED",
      "Confirmation ('yes', 'yeah', 'ok') is only valid immediately after an order preview.",
      "Call preview_order again to show the current order summary and ask the user to confirm.",
      400
    );
  }

  if (!isClearAffirmative(input.latestUserMessage)) {
    throw new DomainError(
      "USER_CONFIRMATION_REQUIRED",
      "The latest user message is not a clear confirmation to place the order.",
      "Ask the user to confirm with 'yes' before calling place_order.",
      400
    );
  }

  if (input.previewCartHash && input.previewCartHash !== input.currentCartHash) {
    throw new DomainError(
      "CART_CHANGED",
      "The cart changed after the last preview_order.",
      "Call preview_order again and ask the user to confirm the updated cart.",
      409
    );
  }

  if (
    input.previewTotal != null &&
    input.previewTotal > HIGH_VALUE_THRESHOLD_RUPEES &&
    input.highValueWarnedTurnIndex != null &&
    input.previewTurnIndex <= input.highValueWarnedTurnIndex
  ) {
    throw new DomainError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      "Orders above ₹2,000 require a separate extra 'yes' after the high-value warning.",
      "Ask the user for an extra 'yes' to confirm the high-value order.",
      400
    );
  }
}
