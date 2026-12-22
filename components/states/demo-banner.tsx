import { Icon } from "@/components/ui/icon";

import "./states.css";

/** Demo mode: no backend answered, so the screen shows sample data and stores nothing. */
export function DemoBanner() {
  return (
    <p className="demo-banner" role="status">
      <Icon name="circle-minus" size={14} /> Demo data — the backend isn&rsquo;t connected, so
      nothing on this screen is stored or real.
    </p>
  );
}
