// Run: node --test extension/tests/
// Amazon / eBay readers. The fixtures copy the structure of the real pages (data-hook
// attributes on Amazon, review-item classes on eBay); they need jsdom, and are skipped
// without it (npm i jsdom in any folder on NODE_PATH).
const test = require("node:test");
const assert = require("node:assert");
const I = require("../intl.js");

let JSDOM = null;
try {
  ({ JSDOM } = require("jsdom"));
} catch (_) {}
const dom = (html, url = "https://www.amazon.com/") => new JSDOM(html, { url }).window.document;
const skip = !JSDOM && "jsdom not installed";

test("English model matching: whole words, brand required, accessories rejected", () => {
  const en = { brand: "Xiaomi", model: "Smart Air Purifier 4 Pro", aliases: ["AC-M15-SC"] };
  assert.ok(I.englishMatches("Xiaomi Smart Air Purifier 4 Pro, H13 HEPA, 500 sq ft", en));
  assert.ok(I.englishMatches("XIAOMI AC-M15-SC air purifier", en));
  assert.ok(I.englishMatches("Xiaomi ACM15SC purifier", en));
  assert.ok(!I.englishMatches("Xiaomi Smart Air Purifier 4 Lite", en)); // other model
  assert.ok(!I.englishMatches("Xiaomi Smart Air Purifier 4 Pro 14 Pro", { brand: "Xiaomi", model: "Purifier 41" }));
  assert.ok(!I.englishMatches("Replacement Filter for Xiaomi Smart Air Purifier 4 Pro", en));
  assert.ok(!I.englishMatches("Compatible with Xiaomi Smart Air Purifier 4 Pro", en));
  assert.ok(!I.englishMatches("Levoit Core 400S Smart Air Purifier 4 Pro", en)); // brand missing
  assert.ok(!I.englishMatches("Xiaomi anything", { brand: "Xiaomi", model: "Pro" })); // too vague
  assert.ok(!I.englishMatches("Xiaomi Smart Air Purifier 4 Pro", null));
});

test("Amazon search results", { skip }, () => {
  const d = dom(`
    <div data-component-type="s-search-result" data-asin="B0ABCDE123">
      <span class="puis-sponsored-label-text">Sponsored</span>
      <h2 aria-label="Sponsored Ad - Xiaomi Smart Air Purifier 4 Pro"><span>Xiaomi Smart Air Purifier 4 Pro</span></h2>
      <span class="a-icon-alt">4.4 out of 5 stars</span>
      <span aria-label="1,234 ratings">1,234</span>
      <span class="a-price"><span class="a-offscreen">$249.99</span></span>
    </div>
    <div data-component-type="s-search-result" data-asin="B0ZZZZZ999">
      <h2><a href="/dp/B0ZZZZZ999"><span>Replacement Filter for Xiaomi 4 Pro</span></a></h2>
    </div>
    <div data-component-type="s-search-result" data-asin=""><h2>empty asin</h2></div>`);
  const r = I.amazonSearch(d);
  assert.equal(r.length, 2);
  assert.deepEqual(
    { id: r[0].id, title: r[0].title, price: r[0].price, rating: r[0].rating, reviews: r[0].reviews, is_ad: r[0].is_ad },
    { id: "B0ABCDE123", title: "Xiaomi Smart Air Purifier 4 Pro", price: 249.99, rating: 4.4, reviews: "1234", is_ad: true },
  );
  assert.equal(r[0].url, "https://www.amazon.com/dp/B0ABCDE123");
  assert.equal(r[1].is_ad, false);
});

test("Amazon reviews: title, stars, date, verified, Vine, helpful", { skip }, () => {
  const d = dom(`
    <ul id="cm_cr-review_list">
      <li data-hook="review" id="R2ABCDEF12345">
        <span class="a-profile-name">Pat</span>
        <a data-hook="review-title"><i data-hook="review-star-rating"><span class="a-icon-alt">2.0 out of 5 stars</span></i>
          <span>2.0 out of 5 stars</span><span>Filter alarm after 6 months</span></a>
        <span data-hook="review-date">Reviewed in the United States on March 3, 2025</span>
        <a data-hook="format-strip">Color: White</a>
        <span data-hook="avp-badge">Verified Purchase</span>
        <span data-hook="review-body"><span>Quiet at night, but the filter alarm came on at 6 months. A new filter is $60.</span></span>
        <span data-hook="helpful-vote-statement">12 people found this helpful</span>
      </li>
      <li data-hook="review" id="R9VINE000001">
        <span class="a-profile-name">Sam</span>
        <span class="a-color-success">Vine Customer Review of Free Product</span>
        <span data-hook="review-date">Reviewed in the United States on January 5, 2025</span>
        <span data-hook="review-body">Great product, works as described.</span>
        <span data-hook="helpful-vote-statement">One person found this helpful</span>
      </li>
      <li data-hook="review" id="R3EMPTY00001"><span data-hook="review-body"></span></li>
    </ul>`);
  const r = I.amazonReviews(d);
  assert.equal(r.length, 2);
  assert.equal(r[0].id, "amazon:R2ABCDEF12345");
  assert.equal(r[0].content, "Filter alarm after 6 months\nQuiet at night, but the filter alarm came on at 6 months. A new filter is $60.");
  assert.equal(r[0].score, 2);
  assert.equal(r[0].date, "2025-03-03");
  assert.equal(r[0].reviewed_in, "the United States");
  assert.equal(r[0].verified_purchase, true);
  assert.equal(r[0].vine, false);
  assert.equal(r[0].likes, 12);
  assert.equal(r[0].sku, "Color: White");
  assert.equal(r[0].lang, "en");
  assert.equal(r[0].kind, "review");
  assert.equal(r[1].vine, true);
  assert.equal(r[1].likes, 1);
  assert.equal(r[1].verified_purchase, false);
});

test("eBay search keeps only real listings, with the product rating count", { skip }, () => {
  const d = dom(`
    <ul class="srp-results">
      <li class="s-item"><a href="https://www.ebay.com/itm/123456"><div class="s-item__title">Shop on eBay</div></a></li>
      <li class="s-item"><a href="https://www.ebay.com/itm/234567890123?hash=x">
        <div class="s-item__title"><span>New Listing</span>Dyson Purifier Cool TP07 Air Purifier</div></a>
        <span class="s-item__price">$399.99</span><span class="s-item__reviews-count">57 product ratings</span></li>
      <li class="s-card"><a href="https://www.ebay.com/itm/Dyson-TP07/345678901234">
        <span class="s-card__title">Dyson TP07 Purifier Cool</span></a><span class="s-card__price">$1,029.00</span></li>
    </ul>`, "https://www.ebay.com/sch/i.html?_nkw=x");
  const r = I.ebaySearch(d);
  assert.equal(r.length, 2);
  assert.equal(r[0].id, "234567890123");
  assert.equal(r[0].title, "Dyson Purifier Cool TP07 Air Purifier");
  assert.equal(r[0].price, 399.99);
  assert.equal(r[0].reviews, "57");
  assert.equal(r[1].id, "345678901234");
  assert.equal(r[1].price, 1029);
  assert.equal(r[1].reviews, "");
});

test("eBay product reviews, the link to all reviews, and the next page", { skip }, () => {
  const d = dom(`
    <a href="https://www.ebay.com/urw/Dyson-TP07/product-reviews/12345?pgn=1">See all 57 reviews</a>
    <div class="ebay-review-section">
      <div class="ebay-review-section-l">
        <div class="star-rating" aria-label="3 out of 5 stars."></div>
        <a class="review-item-author">bob_123</a><span class="review-item-date">Feb 09, 2024</span>
      </div>
      <div class="ebay-review-section-r">
        <h3 class="review-item-title">Loud on max</h3>
        <p class="review-item-content">Cleans the air well but is loud on max and the app drops wifi.</p>
        <div class="review-attr">Verified purchase: Yes | Condition: New | Sold by: shop</div>
        <span class="positive-h-c">4</span>
      </div>
    </div>
    <a class="pagination__next" href="https://www.ebay.com/urw/Dyson-TP07/product-reviews/12345?pgn=2">Next</a>`,
  "https://www.ebay.com/urw/Dyson-TP07/product-reviews/12345");
  const r = I.ebayReviews(d);
  assert.equal(r.length, 1);
  assert.equal(r[0].content, "Loud on max\nCleans the air well but is loud on max and the app drops wifi.");
  assert.equal(r[0].score, 3);
  assert.equal(r[0].user, "bob_123");
  assert.equal(r[0].date, "2024-02-09");
  assert.equal(r[0].verified_purchase, true);
  assert.equal(r[0].sku, "Condition: New");
  assert.equal(r[0].likes, 4);
  assert.match(r[0].id, /^ebay:h/);
  assert.match(I.ebayAllReviewsLink(d), /product-reviews\/12345\?pgn=1$/);
  assert.match(I.ebayNextPage(d), /pgn=2$/);
});
