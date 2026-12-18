import type { OpenEngagement } from "#src/engagement/session.ts";
import type { ActionContext } from "#src/tui/action.ts";

/**
 * The engagement an action runs on. The app runs an action that needs one only while one is
 * open, so a missing one is a bug in the app, not something the assessor did.
 */
export function opened(context: ActionContext): OpenEngagement {
  if (context.opened === null) throw new Error("An engagement action ran with none open");
  return context.opened;
}
