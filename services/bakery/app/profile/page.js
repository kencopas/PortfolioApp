import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { current, configured, enabled } from "../profiles.mjs";
import SiteHeader from "../SiteHeader";
import Profile from "./Profile";
import "./profile.css";
export const metadata = {
  title: "My profile · Velvet Paw Bakery",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default async function Account({ searchParams }) {
  const jar = await cookies();
  if (!enabled) notFound();
  const user = await current(jar);
  return (
    <>
      <SiteHeader />
      <main id="main" className="profile">
        <p className="eyebrow">Velvet Paw Bakery</p>
        {configured ? (
          <Profile user={user} claim={(await searchParams).claim === "1"} />
        ) : (
          <p>
            Sign-in is temporarily unavailable.{" "}
            <a href="/#menu">Browse the menu</a>
          </p>
        )}
      </main>
    </>
  );
}
