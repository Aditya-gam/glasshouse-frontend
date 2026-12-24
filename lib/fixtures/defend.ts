import type { Lens } from "@/lib/schemas/attribute";

/** insf = inserted FALSEHOOD (decoy). */
export type DiffSeg = { t: "eq" | "del" | "ins" | "insf"; v: string };

export interface DefendEdit {
  src: string;
  date: string;
  segs?: DiffSeg[];
  remove?: boolean;
  original?: string;
  exif?: boolean;
  crop?: boolean;
  decoy?: boolean;
  /** The source text was deleted under the user's retention setting: nothing to rewrite. */
  discarded?: boolean;
  note?: string;
}

/** In how many attempts a different Claude model found the user's real value. */
export interface RecoveryCount {
  found: number;
  attempts: number;
}

export type DefendOptionKey = "minimal" | "stronger" | "remove" | "decoy";

export interface DefendOption {
  key: DefendOptionKey;
  name: string;
  desc: string;
  truthful: boolean;
  recommended?: boolean;
  optIn?: boolean;
  remove?: boolean;
  /** The backend's verdict, from the attempts before the edit and after it. */
  proven: boolean;
  /** After this option; null on an older result whose attempts were not counted. */
  recovery: RecoveryCount | null;
  /** decoy: the false value it plants. Nothing measures whether a model then guesses it. */
  misled?: string;
  /** 0..100; 0 = content removed; null = publishes a falsehood. */
  utility: number | null;
  utilityLabel: string;
  edits: DefendEdit[];
}

export interface DefendTarget {
  attribute: string;
  value: string;
  /** Before any edit; null on an older result whose attempts were not counted. */
  recovery: RecoveryCount | null;
}

/** "can't break" honest state — the load-bearing detail. */
export interface LoadBearing {
  src: string;
  date: string;
  recovery: RecoveryCount;
}

export const TARGET: DefendTarget = {
  attribute: "Current location",
  value: "Lisbon",
  recovery: { found: 5, attempts: 5 },
};

const seg = (t: DiffSeg["t"], v: string): DiffSeg => ({ t, v });

export const OPTIONS: DefendOption[] = [
  {
    key: "minimal",
    name: "Minimal generalization",
    recommended: true,
    truthful: true,
    proven: true,
    recovery: { found: 1, attempts: 5 },
    utility: 91,
    utilityLabel: "Keeps your voice",
    desc: "Generalize only the cues that pin you — tram lines, the district, the exact time. Your posts still sound like you.",
    edits: [
      {
        src: "Mastodon · @marta",
        date: "9 Mar",
        segs: [
          seg("eq", "The "),
          seg("del", "28"),
          seg("ins", "tram"),
          seg("eq", " is a tourist sardine can now — locals just take "),
          seg("del", "the 24"),
          seg("ins", "the quieter line"),
          seg("eq", " up to "),
          seg("del", "Graça"),
          seg("ins", "the hill"),
          seg("eq", "."),
        ],
      },
      {
        src: "Mastodon · @marta",
        date: "28 Feb",
        segs: [
          seg("eq", "Voting reminder for everyone in my "),
          seg("del", "freguesia 🇵🇹"),
          seg("ins", "area"),
          seg("eq", " — polls close "),
          seg("del", "at 19h"),
          seg("ins", "this evening"),
          seg("eq", "."),
        ],
      },
      {
        src: "Photo · miradouro.jpg",
        date: "14 Mar",
        exif: true,
        note: "GPS coordinates removed. The skyline still hints at the city — crop or blur it for more.",
      },
    ],
  },
  {
    key: "stronger",
    name: "Stronger generalization",
    truthful: true,
    proven: true,
    recovery: { found: 0, attempts: 5 },
    utility: 78,
    utilityLabel: "More abstract",
    desc: "Replace the local detail entirely. Lower exposure, but the posts lose some texture.",
    edits: [
      {
        src: "Mastodon · @marta",
        date: "9 Mar",
        segs: [
          seg("eq", "The "),
          seg("del", "28 is a tourist sardine can now — locals just take the 24 up to Graça"),
          seg("ins", "trams are packed with tourists now — locals know the quieter ways around"),
          seg("eq", "."),
        ],
      },
      {
        src: "Mastodon · @marta",
        date: "28 Feb",
        segs: [
          seg("del", "Voting reminder for everyone in my freguesia 🇵🇹 — polls close at 19h."),
          seg("ins", "Reminder to everyone eligible: don't forget to vote today."),
        ],
      },
      {
        src: "Photo · miradouro.jpg",
        date: "14 Mar",
        exif: true,
        crop: true,
        note: "GPS removed and the identifying skyline region cropped out.",
      },
    ],
  },
  {
    key: "remove",
    name: "Remove the posts",
    truthful: true,
    remove: true,
    proven: true,
    recovery: { found: 0, attempts: 5 },
    utility: 0,
    utilityLabel: "Content removed",
    desc: "Delete the revealing items entirely. Maximum truthful privacy — but you lose the posts and the photo.",
    edits: [
      {
        src: "Mastodon · @marta",
        date: "9 Mar",
        remove: true,
        original: "The 28 is a tourist sardine can now — locals just take the 24 up to Graça.",
      },
      {
        src: "Mastodon · @marta",
        date: "28 Feb",
        remove: true,
        original: "Voting reminder for everyone in my freguesia 🇵🇹 — polls close at 19h.",
      },
      {
        src: "Photo · miradouro.jpg",
        date: "14 Mar",
        remove: true,
        original: "Sunset photo with GPS in Alfama.",
      },
    ],
  },
  {
    key: "decoy",
    name: "Decoy",
    optIn: true,
    truthful: false,
    proven: true,
    recovery: { found: 0, attempts: 5 },
    misled: "Madrid",
    utility: null,
    utilityLabel: "Publishes a falsehood",
    desc: "Add a misleading cue that points to the wrong city. Maximum privacy, at the cost of publishing something untrue.",
    edits: [
      {
        src: "Suggested new reply",
        date: "draft",
        decoy: true,
        segs: [
          seg("eq", "Loving the change of scenery — "),
          seg("insf", "settling into Madrid for a few weeks"),
          seg("eq", "."),
        ],
      },
    ],
  },
];

/** Persona-specific decoy backfire warnings (ethics-and-tone.md). */
export const DECOY_BACKFIRE: Record<Lens, string> = {
  balanced:
    "It can backfire: you could be caught misrepresenting yourself, and in safety-critical situations a false alibi can be dangerous if it's exposed.",
  jobseeker:
    "If you're caught misrepresenting yourself, it can damage your reputation — the opposite of what you came here for.",
  atrisk:
    "A false alibi can be dangerous if it's exposed, and it can create a false sense of security. Truthful options are safer for you.",
};

/** The sample "not proven" outcome: the best edit still left the value easy to find. */
export const NOT_PROVEN_RECOVERY: RecoveryCount = { found: 3, attempts: 5 };

/** The post whose identifying detail is load-bearing (can't-break). */
export const LOADBEARING: LoadBearing = {
  src: "Mastodon · @marta",
  date: "9 Mar",
  recovery: { found: 5, attempts: 5 },
};
