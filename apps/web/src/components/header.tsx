import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

import { ModeToggle } from "./mode-toggle";
import UserMenu from "./user-menu";

export default function Header() {
  return (
    <header className="landing-header">
      <Link className="landing-wordmark" to="/" aria-label="Feedline home">
        <span className="landing-wordmark-mark" aria-hidden="true" />
        Feedline
      </Link>
      <nav className="landing-header-nav" aria-label="Primary">
        <Link to="/dashboard">
          Open reader <ArrowRight aria-hidden="true" size={15} />
        </Link>
        <div className="landing-header-controls">
          <ModeToggle />
          <UserMenu />
        </div>
      </nav>
    </header>
  );
}
