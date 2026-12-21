export default function SiteHeader({ orders = false }) {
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
