import { address, mapUrl, pickupPolicy } from "./location.mjs";
export default function Collection() {
  return (
    <div className="collection">
      <strong>Westchase pickup</strong>
      <a href={mapUrl} target="_blank" rel="noreferrer">
        {address} ↗
      </a>
      <span>{pickupPolicy}</span>
    </div>
  );
}
