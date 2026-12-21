import { cookies } from "next/headers";
import { current, enabled } from "./profiles.mjs";
import { validCardToken } from "./cardOffer.mjs";
import SiteHeader, { Logo } from "./SiteHeader";
import { address, mapUrl, pickupPolicy } from "./location.mjs";
import Menu from "./Menu";
import { dateKey } from "./pricing.mjs";
import { catalog, settings, simulate, stripe, live } from "./database.mjs";
export const dynamic = "force-dynamic";
export default async function Home({ searchParams }) {
  const token = (await searchParams).discount_token;
  const cardToken = validCardToken(token) ? token : null;
  const user = enabled ? await current(await cookies()) : null;
  const config = await settings();
  const items = await catalog(config);
  return (
    <>
      <SiteHeader />
      <main id="main">
        <section className="hero" id="home" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow">Welcome to Velvet Paw Bakery</p>
            {cardToken && !enabled && (
              <p className="eyebrow">Business card · 10% off your order</p>
            )}
            <h1 id="hero-title">
              A little sweetness.
              <br />
              <em>A little everyday joy.</em>
            </h1>
            <p className="intro">
              Homemade in Westchase, Florida. {pickupPolicy}
            </p>
            <div className="hero-actions">
              <a className="button" href="#today">
                Available today
              </a>{" "}
              <a className="plan" href="#plan">
                Plan a pickup
              </a>
            </div>
          </div>
          <div className="hero-art">
            <Logo className="hero-logo" />
            <p className="art-caption">
              Velvet Paw <span>Bakery</span>
            </p>
          </div>
        </section>
        <div className="welcome-strip" aria-hidden="true">
          <span>Make room for a sweet moment</span>
          <span>✳</span>
          <span>Westchase, Florida</span>
          <span>✳</span>
          <span>Pickup by appointment</span>
        </div>
        <Menu
          cardToken={cardToken}
          welcome={enabled ? user?.welcome || "verify" : "legacy"}
          profileEmail={user?.email || ""}
          config={config}
          initialDay={dateKey(new Date())}
          items={items}
          mode={
            live ? "live" : simulate ? "demo" : stripe ? "stripe" : "offline"
          }
        />
        <section
          className="about section"
          id="about"
          aria-labelledby="about-title"
        >
          <div>
            <p className="eyebrow">A little about us</p>
            <h2 id="about-title">
              Hello from
              <br />
              <em>Velvet Paw.</em>
            </h2>
          </div>
          <div className="about-copy">
            <p className="large-copy">
              Meet Taylor, the baker. And Tea, the cat behind the logo.
            </p>
            <p>
              Velvet Paw Bakery is a home bakery serving the Westchase, Florida
              community. Taylor Driver makes our homemade baked goods under
              Florida’s cottage food law. Her cat Tea is our mascot and the
              familiar face in our logo.
            </p>
            <p>
              Choose a pickup window when you order. We’ll share arrival
              instructions on your order page. If you need a different
              arrangement, please contact Taylor before ordering.
            </p>
          </div>
        </section>
        <section
          className="contact section"
          id="contact"
          aria-labelledby="contact-title"
        >
          <div>
            <p className="eyebrow">Say hello</p>
            <h2 id="contact-title">
              Let’s stay
              <br />
              <em>in touch.</em>
            </h2>
            <p>Questions about your order or pickup? Call or email Taylor.</p>
          </div>
          <div className="contact-card">
            <span className="contact-label">Contact Velvet Paw Bakery</span>
            <h3>Taylor Driver</h3>
            <dl className="contact-details">
              <div>
                <dt>Email</dt>
                <dd>
                  <a href="mailto:tay@velvetpawbakery.com">
                    tay@velvetpawbakery.com
                  </a>
                </dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>
                  <a href="tel:+17276677911">(727) 667-7911</a>
                </dd>
              </div>
              <div>
                <dt>Our community</dt>
                <dd>Westchase, Florida</dd>
              </div>
              <div>
                <dt>Pickup address</dt>
                <dd>
                  <address>
                    <a href={mapUrl} target="_blank" rel="noreferrer">
                      {address} ↗
                    </a>
                  </address>
                </dd>
              </div>
            </dl>
            <div className="social-links" aria-label="Social media">
              <a href="https://www.instagram.com/velvetpawbakery/">
                Instagram ↗
              </a>
              <a href="https://www.tiktok.com/@velvetpawbakery">TikTok ↗</a>
            </div>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <a className="footer-brand" href="#home">
          Velvet Paw Bakery
        </a>
        <p>A little patience. A little sweetness.</p>
        <a href="#home">Back to top ↑</a>
      </footer>
    </>
  );
}
