import { cookies } from "next/headers";
import { current, enabled } from "../profiles.mjs";
import SiteHeader from "../SiteHeader";
import OrderList from "./OrderList";
import "./orders.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "My Orders · Velvet Paw Bakery",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: null },
};

export default async function Orders() {
  const user = enabled ? await current(await cookies()) : null;
  return (
    <>
      <SiteHeader orders />
      <main id="main" className="orders">
        <p className="eyebrow">Velvet Paw Bakery</p>
        <h1>
          My <em>Orders</em>
        </h1>
        <p>
          {user
            ? "Your profile orders and private links saved on this device."
            : "Orders saved in this browser. Open a private confirmation link here to add an order from another device."}
          {enabled && !user && (
            <a href="/profile"> Sign in for your other orders.</a>
          )}
        </p>
        <OrderList />
        <a className="button" href="/#menu">
          Browse the menu
        </a>
      </main>
    </>
  );
}
