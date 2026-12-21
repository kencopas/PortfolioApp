import { cookies } from "next/headers";
import { current, enabled } from "./profiles.mjs";
export default async function SiteHeader({ orders = false }) {
  const user = enabled ? await current(await cookies()) : null;
  const initials = user?.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <a
          className="wordmark"
          href="/#home"
          aria-label="Velvet Paw Bakery home"
        >
          <Logo decorative className="header-logo" />
          <span>
            Velvet Paw <small>Bakery</small>
          </span>
        </a>
        <nav aria-label="Main navigation">
          <a href="/#menu">Menu</a>
          <a href="/orders" aria-current={orders ? "page" : undefined}>
            My Orders
          </a>
          <a href="/#about">About</a>
          <a href="/#contact">Contact</a>
        </nav>
        {enabled && (
          <a className="profile-icon" href="/profile" aria-label="My profile">
            {initials || (
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                aria-hidden="true"
              >
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21a8 8 0 0 1 16 0" />
              </svg>
            )}
          </a>
        )}
      </header>
    </>
  );
}
export const Logo = ({ className = "", decorative = false }) => (
  <img
    className={className}
    src="/logo-circle.png"
    alt={decorative ? "" : "Velvet Paw Bakery cat and coffee cup logo"}
    width="1024"
    height="1024"
  />
);
