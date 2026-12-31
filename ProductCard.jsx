function ProductCard({ item, onView, onContact }) {
  const isRent = item?.type === "rent";
  const image = item?.imageUrl || item?.image;

  const formatPrice = (price) => {
    if (
      price === null ||
      price === undefined ||
      price === "" ||
      !Number.isFinite(Number(price))
    ) {
      return "Price unavailable";
    }

    return new Intl.NumberFormat("en-NP", {
      style: "currency",
      currency: "NPR",
      maximumFractionDigits: 0
    }).format(Number(price));
  };

  return (
    <article className="product-card">
      <div className="product-image">
        {image ? (
          <img
            src={image}
            alt={item?.title || "Clothing item"}
            className="product-photo"
          />
        ) : (
          <div className="no-product-image">
            <span>CLOTH.APP</span>
            <small>PRODUCT IMAGE</small>
          </div>
        )}

        <span className={isRent ? "badge rent" : "badge sale"}>
          {isRent ? "FOR RENT" : "PRE-LOVED"}
        </span>

        <button
          className="quick-view"
          type="button"
          onClick={() => onView?.(item)}
          aria-label={`View ${item?.title || "product"}`}
        >
          ↗
        </button>
      </div>

      <div className="product-info">
        <div className="product-meta">
          <span>{item?.category || "Fashion"}</span>
          <span>{item?.size || "Free Size"}</span>
        </div>

        <h3>{item?.title || "Untitled item"}</h3>

        <div className="product-extra-info">
          <span>{item?.condition || "Pre-loved"}</span>
          <span>{item?.location || "Nepal"}</span>
        </div>

        <div className="product-bottom">
          <div className="price-block">
            <strong>{formatPrice(item?.price)}</strong>
            <small>{isRent ? "/ day" : "/ item"}</small>
          </div>

          <button
            className="view-button"
            type="button"
            onClick={() => onView?.(item)}
          >
            View item ↗
          </button>
        </div>

        {onContact && (
          <button
            className="contact-seller-button"
            type="button"
            onClick={() => onContact(item)}
          >
            Contact Seller
          </button>
        )}
      </div>
    </article>
  );
}

export default ProductCard;
