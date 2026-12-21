const form = document.querySelector('#new input[name="sold"]')?.form;
if (form) {
  const total = form.elements.namedItem("yield");
  const sold = form.elements.namedItem("sold");
  const preview = form.querySelector("output");
  function updateRemaining() {
    const quantity = total.valueAsNumber;
    const reserved = sold.value === "" ? 0 : sold.valueAsNumber;
    if (total.validity.valid) sold.max = String(quantity);
    else sold.removeAttribute("max");
    preview.textContent = !total.validity.valid
      ? ""
      : sold.validity.rangeOverflow
        ? "Already sold can’t exceed the batch size."
        : !sold.validity.valid
          ? "Enter a whole number of pieces or slices."
          : quantity === reserved
            ? "Sold out · None available online"
            : `${quantity - reserved} of ${quantity} available online`;
  }
  form.addEventListener("input", updateRemaining);
  updateRemaining();
}
