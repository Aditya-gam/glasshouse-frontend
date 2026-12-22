import "server-only";

import { isDemoMode } from "@/lib/dal/backend";
import { listInferences } from "@/lib/dal/inferences";
import { ATTRIBUTES } from "@/lib/fixtures/attributes";
import { attrItemsSchema, type AttrItem } from "@/lib/schemas/attribute";

export interface AuditedAttributes {
  attrs: AttrItem[];
  /** True when `attrs` came from the backend; false = demo mode. */
  live: boolean;
}

/**
 * The audited subject's inferred attributes (`GET /v1/inferences`), or the sample set in demo
 * mode. An EMPTY live result is real data (no audit has run yet). A backend error throws:
 * sample findings must never pass for a user's own.
 */
export async function getAttributes(): Promise<AuditedAttributes> {
  if (isDemoMode()) return { attrs: attrItemsSchema.parse(ATTRIBUTES), live: false };
  return { attrs: await listInferences(), live: true };
}
