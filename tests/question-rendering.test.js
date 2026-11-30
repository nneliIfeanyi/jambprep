import { formatQuestionText, questionImage, watchQuestionImages } from "../assets/js/dom.js";

export function testQuestionRendering() {
  const assert = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const container = document.createElement("div");
  container.innerHTML = formatQuestionText('A <em class="unsafe" data-x="unsafe" aria-label="unsafe" onclick="alert(1)">word</em> &amp; H<sub>2</sub>O\nnext');
  assert(container.querySelector("em")?.textContent === "word", "Emphasis was lost.");
  assert(container.querySelector("em").attributes.length === 0, "Formatting attributes were retained.");
  assert(container.querySelector("sub")?.textContent === "2", "Subscript was lost.");
  assert(container.textContent === "A word & H2O\nnext", "Entities or newlines were changed.");

  container.innerHTML = formatQuestionText('<script>alert(1)</script><img src=x onerror=alert(1)><svg onload=alert(1)></svg><a href="javascript:alert(1)">safe</a>');
  assert(container.textContent === "safe", "Active content was not removed.");
  assert(!container.querySelector("script, img, svg, a, [onerror], [onload]"), "Unsafe markup was retained.");

  watchQuestionImages(container);
  container.innerHTML = questionImage({ image: "https://example.test/missing.png" });
  const image = container.querySelector("img");
  assert(image && container.querySelector("[role=status]").hidden, "Valid diagram was not rendered.");
  image.dispatchEvent(new Event("error"));
  assert(!container.querySelector("img") && !container.querySelector("[role=status]").hidden, "A failed diagram was not reported.");
  container.innerHTML = questionImage({ image: "http://example.test/insecure.png" });
  assert(!container.querySelector("img") && container.querySelector("[role=status]"), "Unsupported diagram was not reported.");
  container.innerHTML = questionImage({ image: null, imageUnavailable: true });
  assert(container.querySelector("[role=status]"), "Rejected provider diagram was not reported.");
  assert(questionImage({ image: null }) === "", "A question without a diagram showed an error.");
}
