import Link from "next/link";

import { Icon } from "@/components/ui/icon";

import "./states.css";

interface ContentDiscardedProps {
  /** What the deletion means on this screen: what was kept, what cannot be shown. */
  children: React.ReactNode;
  /** Heading level that fits the surrounding outline. */
  headingLevel?: 2 | 3;
}

/**
 * The source text was deleted under the user's own retention setting. This is the outcome
 * they chose, so it is stated plainly: neither an error nor an empty screen.
 */
export function ContentDiscarded({ children, headingLevel = 2 }: ContentDiscardedProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="discarded">
      <Icon name="trash-2" size={18} className="discarded-ic" />
      <div>
        <Heading className="discarded-title">Original text deleted</Heading>
        <div className="discarded-body">{children}</div>
        <Link href="/account#retention" className="discarded-link">
          Review retention in Account
        </Link>
      </div>
    </div>
  );
}
