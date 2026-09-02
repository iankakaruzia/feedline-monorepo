import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight, Bookmark, Layers3, LibraryBig } from "lucide-react";

import { GuestEntryButton } from "@/components/guest-entry-button";

export const Route = createFileRoute("/")({
  component: HomeComponent,
  head: () => ({
    meta: [
      { title: "Feedline | Your front page for tech content" },
      {
        name: "description",
        content:
          "Gather the blogs, changelogs, newsletters, and ideas you care about in one calm reading space.",
      },
      {
        property: "og:title",
        content: "Feedline | Your front page for tech content",
      },
      {
        property: "og:description",
        content:
          "A calm, customizable reading space for the tech content you care about.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      {
        name: "twitter:title",
        content: "Feedline | Your front page for tech content",
      },
      {
        name: "twitter:description",
        content:
          "A calm, customizable reading space for the tech content you care about.",
      },
    ],
  }),
});

const features = [
  {
    icon: LibraryBig,
    title: "One place for what matters",
    description:
      "Bring blogs, newsletters, changelogs, and publications into one focused queue.",
  },
  {
    icon: Layers3,
    title: "Make it yours",
    description:
      "Shape your reading desk with categories for frontend, design, AI, and everything in between.",
  },
  {
    icon: Bookmark,
    title: "Read at your own pace",
    description:
      "Scan quickly, settle in, and keep the pieces worth returning to close at hand.",
  },
];

function HomeComponent() {
  return (
    <div className="landing-page">
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-copy">
          <p className="landing-eyebrow">A better way to keep up</p>
          <h1 id="landing-title">
            Your personalized front page for <em>tech content.</em>
          </h1>
          <p className="landing-intro">
            Feedline gathers the writing, releases, and ideas you care about
            into one calm place to read.
          </p>
          <div className="landing-actions">
            <GuestEntryButton />
            <Link className="landing-secondary-action" to="/login">
              Sign Up
              <ArrowUpRight aria-hidden="true" size={16} />
            </Link>
          </div>
          <p className="landing-note">
            Try the full experience first. No account required.
          </p>
        </div>
        <DashboardPreview />
      </section>

      <section className="landing-features" aria-labelledby="features-title">
        <div className="landing-section-heading">
          <p className="landing-eyebrow">The reading desk</p>
          <h2 id="features-title">Less hunting. More reading.</h2>
        </div>
        <ul className="feature-grid">
          {features.map(({ icon: Icon, title, description }) => (
            <li className="feature-card" key={title}>
              <span className="feature-icon">
                <Icon aria-hidden="true" size={20} strokeWidth={1.75} />
              </span>
              <h3>{title}</h3>
              <p>{description}</p>
            </li>
          ))}
        </ul>
      </section>

      <section
        className="landing-bottom-callout"
        aria-labelledby="callout-title"
      >
        <div>
          <p className="landing-eyebrow">Your attention is valuable</p>
          <h2 id="callout-title">Make room for the good stuff.</h2>
        </div>
        <Link className="landing-text-link" to="/login">
          Create your reading space{" "}
          <ArrowUpRight aria-hidden="true" size={16} />
        </Link>
      </section>
    </div>
  );
}

function DashboardPreview() {
  return (
    <div
      className="dashboard-preview"
      role="img"
      aria-label="Preview of the Feedline reading desk"
    >
      <div className="preview-topbar">
        <div className="preview-brand">
          <span className="preview-brand-mark" aria-hidden="true" />
          Feedline
        </div>
        <span className="preview-avatar" aria-hidden="true">
          FK
        </span>
      </div>
      <div className="preview-layout">
        <aside className="preview-sidebar" aria-hidden="true">
          <span className="preview-label">Your library</span>
          <span className="preview-nav-item preview-nav-item-active">
            All items <b>24</b>
          </span>
          <span className="preview-nav-item">
            Saved <b>8</b>
          </span>
          <span className="preview-label preview-label-spaced">Topics</span>
          <span className="preview-nav-item">Frontend</span>
          <span className="preview-nav-item">Design</span>
          <span className="preview-nav-item">AI &amp; data</span>
        </aside>
        <div className="preview-feed" aria-hidden="true">
          <div className="preview-heading-row">
            <div>
              <span className="preview-kicker">Tuesday, September 2</span>
              <strong>All items</strong>
            </div>
            <span className="preview-filter">Newest first</span>
          </div>
          <PreviewItem
            source="CSS-Tricks"
            title="The little details that make a UI feel fast"
            time="2h ago"
            tone="blue"
          />
          <PreviewItem
            source="The Pragmatic Engineer"
            title="What strong engineering teams do differently"
            time="4h ago"
            tone="purple"
          />
          <PreviewItem
            source="A List Apart"
            title="Designing for the space between things"
            time="Yesterday"
            tone="green"
            read
          />
        </div>
      </div>
    </div>
  );
}

function PreviewItem({
  source,
  title,
  time,
  tone,
  read = false,
}: {
  source: string;
  title: string;
  time: string;
  tone: string;
  read?: boolean;
}) {
  return (
    <article className={`preview-item ${read ? "preview-item-read" : ""}`}>
      <span
        className={`preview-source-icon preview-source-icon-${tone}`}
        aria-hidden="true"
      />
      <div className="preview-item-copy">
        <span className="preview-item-meta">
          {source} <i /> {time}
        </span>
        <strong>{title}</strong>
        <span className="preview-excerpt">
          A thoughtful look at building better systems, with less noise and more
          intent.
        </span>
      </div>
      {!read && (
        <span className="preview-unread">
          <span className="sr-only">Unread</span>
        </span>
      )}
    </article>
  );
}
