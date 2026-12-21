import SiteHeader from "../SiteHeader";
import OrderList from "./OrderList";
import "./orders.css";

export const metadata = {
  title: "My Orders · Velvet Paw Bakery",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: null },
};

export default function Orders() {
  return (
    <>
      <SiteHeader orders />
      <main id="main" className="orders">
        <p className="eyebrow">Velvet Paw Bakery</p>
        <h1>
          My <em>Orders</em>
        </h1>
        <p>
          Orders saved in this browser. Open a private confirmation link here to
          add an order from another device.
        </p>
        <OrderList />
        <a className="button" href="/#menu">
          Browse the menu
        </a>
      </main>
    </>
  );
}
