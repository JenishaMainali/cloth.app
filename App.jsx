
import { useEffect, useState } from "react";
import ProductCard from "./components/ProductCard";
import "./App.css";
import "./messaging.css";

const API = "http://localhost:5000";

const emptyAuth = {
  name: "",
  email: "",
  password: ""
};

const emptyListing = {
  title: "",
  category: "Traditional",
  type: "sale",
  price: "",
  size: "M",
  description: "",
  imageUrl: "",
  location: "Kathmandu",
  condition: "Good",
  deposit: "",
  phone: "",
  paymentMethods: ["cod"]
};

function formatPrice(price) {
  if (
    price == null ||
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
}

async function readResponse(response) {
  const contentType = response.headers.get("content-type") || "";

  if (!contentType.includes("application/json")) {
    const responseText = await response.text();

    console.error(
      "Expected JSON but received:",
      responseText.slice(0, 300)
    );

    throw new Error(
      "The server returned HTML instead of JSON. Check your backend URL and API routes."
    );
  }

  return response.json();
}

function App() {
  // PRODUCTS
  const [items, setItems] = useState([]);
  const [myItems, setMyItems] = useState([]);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // PRODUCT DETAILS
  const [selectedItem, setSelectedItem] = useState(null);

  // NOTIFICATIONS
  const [notice, setNotice] = useState("");

  // AUTHENTICATION
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("clothUser")) || null;
    } catch {
      return null;
    }
  });

  const [token, setToken] = useState(
    () => localStorage.getItem("clothToken") || ""
  );

  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState(emptyAuth);
  const [authLoading, setAuthLoading] = useState(false);

  // SELL ITEM
  const [sellOpen, setSellOpen] = useState(false);
  const [listing, setListing] = useState(emptyListing);
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState("");
  const [sellLoading, setSellLoading] = useState(false);

  // CHECKOUT / ORDERS
  const [checkoutItem, setCheckoutItem] = useState(null);
  const [checkoutForm, setCheckoutForm] = useState({
    phone: "",
    address: "",
    paymentMethod: "cod"
  });
  const [orderLoading, setOrderLoading] = useState(false);
  const [paymentChecking, setPaymentChecking] = useState(false);

  // MY LISTINGS
  const [showMyListings, setShowMyListings] = useState(false);

  // IN-APP MESSAGES
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [conversations, setConversations] = useState([]);
  const [activeConversation, setActiveConversation] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [messageText, setMessageText] = useState("");
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messageSending, setMessageSending] = useState(false);

  // CONTACT FORM
  const [contactForm, setContactForm] = useState({
    name: "",
    email: "",
    subject: "",
    message: ""
  });

  // NOTIFICATION FUNCTION
  function notify(message) {
    setNotice(message);

    window.clearTimeout(notify.timer);

    notify.timer = window.setTimeout(() => {
      setNotice("");
    }, 3500);
  }

  // CONTACT FORM SUBMISSION
  function handleContactSubmit(event) {
    event.preventDefault();

    const supportEmail = "support@cloth.app";
    const subject = contactForm.subject.trim() || "CLOTH.APP enquiry";
    const body = [
      `Name: ${contactForm.name.trim()}`,
      `Email: ${contactForm.email.trim()}`,
      "",
      contactForm.message.trim()
    ].join("\n");

    window.location.href =
      `mailto:${supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

    notify("Your email app should open with your message ready to send.");
  }

  // CONTACT A LISTING'S SELLER THROUGH CLOTH.APP CHAT
  async function handleContactSeller(item) {
    if (!item) return;
    if (!user || !token) {
      notify("Please log in to message the seller.");
      openAuth("login");
      return;
    }

    const itemId = item.id || item._id;
    if (!itemId) {
      notify("This listing is missing its product ID.");
      return;
    }
    if (String(item.ownerId) === String(user.id)) {
      notify("This is your own listing. You cannot message yourself.");
      return;
    }

    try {
      const response = await fetch(`${API}/api/conversations`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ itemId })
      });
      const data = await readResponse(response);
      if (!response.ok) throw new Error(data.message || "Could not open chat.");

      setActiveConversation(data.conversation);
      setMessagesOpen(true);
      setSelectedItem(null);
      await loadChatMessages(data.conversation.id);
      await loadConversations();
    } catch (err) {
      notify(err.message || "Could not open seller chat.");
    }
  }

  async function loadConversations() {
    if (!token) return;
    try {
      const response = await fetch(`${API}/api/conversations`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await readResponse(response);
      if (!response.ok) throw new Error(data.message || "Could not load messages.");
      setConversations(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Load conversations:", err);
    }
  }

  async function loadChatMessages(conversationId) {
    if (!token || !conversationId) return;
    try {
      setMessagesLoading(true);
      const response = await fetch(`${API}/api/conversations/${conversationId}/messages`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await readResponse(response);
      if (!response.ok) throw new Error(data.message || "Could not load chat messages.");
      setChatMessages(Array.isArray(data) ? data : []);
      await loadConversations();
    } catch (err) {
      notify(err.message || "Could not load chat messages.");
    } finally {
      setMessagesLoading(false);
    }
  }

  async function openMessages() {
    if (!user || !token) {
      openAuth("login");
      notify("Please log in to view your messages.");
      return;
    }
    setMessagesOpen(true);
    await loadConversations();
  }

  async function selectConversation(conversation) {
    setActiveConversation(conversation);
    await loadChatMessages(conversation.id);
  }

  async function handleSendMessage(event) {
    event.preventDefault();
    const text = messageText.trim();
    if (!text || !activeConversation || messageSending) return;
    setMessageSending(true);
    try {
      const response = await fetch(`${API}/api/conversations/${activeConversation.id}/messages`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ text })
      });
      const data = await readResponse(response);
      if (!response.ok) throw new Error(data.message || "Message could not be sent.");
      setChatMessages(previous => [...previous, data.message]);
      setMessageText("");
      await loadConversations();
    } catch (err) {
      notify(err.message || "Message could not be sent.");
    } finally {
      setMessageSending(false);
    }
  }

  // Refresh inbox and the open conversation while the messaging window is open.
  useEffect(() => {
    if (!token) return;
    loadConversations();
    const timer = window.setInterval(() => {
      loadConversations();
      if (messagesOpen && activeConversation?.id) {
        loadChatMessages(activeConversation.id);
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [token, messagesOpen, activeConversation?.id]);

  // AUTH HEADERS
  function authHeaders() {
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    };
  }

  // FETCH ALL PRODUCTS
  async function fetchItems() {
    try {
      setLoading(true);
      setError("");

      const response = await fetch(`${API}/api/items`);
      const data = await readResponse(response);

      if (!response.ok || !Array.isArray(data)) {
        throw new Error(
          data.message || "Unable to load products."
        );
      }

      setItems(data);
    } catch (err) {
      setError(
        err.message || "Could not connect to the server."
      );
    } finally {
      setLoading(false);
    }
  }

  // FETCH USER'S PRODUCTS
  async function fetchMyItems(currentToken = token) {
    if (!currentToken) return;

    try {
      const response = await fetch(`${API}/api/my-items`, {
        headers: {
          Authorization: `Bearer ${currentToken}`
        }
      });

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(
          data.message || "Could not load your listings."
        );
      }

      setMyItems(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Could not load your listings:", err);
    }
  }

  // INITIAL PRODUCT LOAD
  useEffect(() => {
    fetchItems();
  }, []);

  // HANDLE RETURN FROM ESEWA / KHALTI PAYMENT GATEWAYS
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paymentResult = params.get("payment");
    const orderId = params.get("orderId");

    if (!paymentResult && !orderId) return;

    async function verifyReturnedPayment() {
      if (!orderId) {
        notify(paymentResult === "failed"
          ? "Payment was not completed. You can try placing the order again."
          : "You have returned from the payment page.");
        window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
        return;
      }

      setPaymentChecking(true);
      try {
        const response = await fetch(`${API}/api/orders/${encodeURIComponent(orderId)}/payment-status`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        const data = await readResponse(response);
        if (!response.ok) throw new Error(data.message || "Could not verify payment status.");

        const status = String(data.paymentStatus || data.status || data.order?.paymentStatus || "pending").toLowerCase();
        if (["paid", "completed", "success"].includes(status)) {
          notify("Payment verified successfully. Your CLOTH order is confirmed.");
        } else if (["failed", "cancelled", "canceled", "refunded"].includes(status) || paymentResult === "failed") {
          notify("Payment was not completed. Your order has not been marked as paid.");
        } else {
          notify("We have received your return from the gateway. Payment is still being verified.");
        }
      } catch (err) {
        notify(err.message || "Could not verify the payment yet. Please check My Orders.");
      } finally {
        setPaymentChecking(false);
        window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
      }
    }

    verifyReturnedPayment();
  }, []);

  // VERIFY SAVED LOGIN SESSION
  useEffect(() => {
    if (!token) return;

    async function verifySession() {
      try {
        const response = await fetch(`${API}/api/auth/me`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        });

        const data = await readResponse(response);

        if (response.ok) {
          setUser(data.user);

          localStorage.setItem(
            "clothUser",
            JSON.stringify(data.user)
          );

          fetchMyItems(token);
        } else {
          setUser(null);
          setToken("");

          localStorage.removeItem("clothToken");
          localStorage.removeItem("clothUser");
        }
      } catch (err) {
        console.error("Session verification failed:", err);
      }
    }

    verifySession();
  }, []);

  // SEARCH, FILTER AND SORT
  
const filteredItems = [...items]
  .filter((item) => {
    const searchWords = search
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const searchableText = [
      item.title,
      item.category,
      item.location,
      item.condition,
      item.description,
      item.size,
      item.type
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const matchesSearch = searchWords.every((word) =>
      searchableText.includes(word)
    );

    const matchesType =
      typeFilter === "all" || item.type === typeFilter;

    const matchesCategory =
      categoryFilter === "all" ||
      item.category === categoryFilter;

    const matchesLocation =
      locationFilter === "all" ||
      item.location === locationFilter;

    return (
      matchesSearch &&
      matchesType &&
      matchesCategory &&
      matchesLocation
    );
  })
  .sort((a, b) => {
    if (sortBy === "price-low") {
      return Number(a.price) - Number(b.price);
    }

    if (sortBy === "price-high") {
      return Number(b.price) - Number(a.price);
    }

    if (sortBy === "oldest") {
      return new Date(a.createdAt || 0) -
        new Date(b.createdAt || 0);
    }

    return new Date(b.createdAt || 0) -
      new Date(a.createdAt || 0);
  });

      
  // LOGIN AND REGISTER
  async function handleAuthSubmit(event) {
    event.preventDefault();
    setAuthLoading(true);

    try {
      const endpoint =
        authMode === "register"
          ? "/api/auth/register"
          : "/api/auth/login";

      const body =
        authMode === "register"
          ? authForm
          : {
              email: authForm.email,
              password: authForm.password
            };

      const response = await fetch(`${API}${endpoint}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      });

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(
          data.message || "Authentication failed."
        );
      }

      if (!data.token || !data.user) {
        throw new Error("Invalid response from the server.");
      }

      setToken(data.token);
      setUser(data.user);

      localStorage.setItem("clothToken", data.token);
      localStorage.setItem(
        "clothUser",
        JSON.stringify(data.user)
      );

      setAuthOpen(false);
      setAuthForm(emptyAuth);

      await fetchMyItems(data.token);

      notify(
        authMode === "register"
          ? `Welcome to CLOTH, ${data.user.name}!`
          : `Welcome back, ${data.user.name}!`
      );
    } catch (err) {
      notify(err.message);
    } finally {
      setAuthLoading(false);
    }
  }

  // LOGOUT
  async function handleLogout() {
    try {
      if (token) {
        await fetch(`${API}/api/auth/logout`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`
          }
        });
      }
    } catch {
      // Clear local session even if server is unavailable.
    }

    setUser(null);
    setToken("");
    setMyItems([]);
    setConversations([]);
    setActiveConversation(null);
    setChatMessages([]);
    setMessagesOpen(false);
    setShowMyListings(false);
    setSelectedItem(null);

    localStorage.removeItem("clothToken");
    localStorage.removeItem("clothUser");

    notify("You have been logged out.");
  }

  // OPEN SELL FORM
  function openSellForm() {
    if (!user || !token) {
      setAuthMode("login");
      setAuthOpen(true);
      notify("Please log in before listing an item.");
      return;
    }

    setListing({
      ...emptyListing,
      location: user.location || "Kathmandu"
    });

    setImageFile(null);
    setImagePreview("");
    setSellOpen(true);
  }

  // IMAGE VALIDATION AND PREVIEW
  function handleImageChange(event) {
    const file = event.target.files?.[0];

    if (!file) return;

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp"
    ];

    if (!allowedTypes.includes(file.type)) {
      notify("Please upload a JPG, PNG or WEBP image.");
      event.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      notify("Image must be smaller than 5 MB.");
      event.target.value = "";
      return;
    }

    setImageFile(file);

    const reader = new FileReader();

    reader.onload = () => {
      setImagePreview(reader.result);
    };

    reader.onerror = () => {
      notify("Could not preview this image.");
      setImageFile(null);
      setImagePreview("");
    };

    reader.readAsDataURL(file);
  }

  // REMOVE SELECTED PHOTO
  function removeImage() {
    setImageFile(null);
    setImagePreview("");

    const fileInput = document.getElementById("listing-photo");

    if (fileInput) {
      fileInput.value = "";
    }
  }

  // SELL / PUBLISH ITEM
  async function handleSellSubmit(event) {
    event.preventDefault();

    if (!user || !token) {
      notify("Please log in first.");
      return;
    }

    if (!listing.title.trim()) {
      notify("Please enter your item title.");
      return;
    }

    if (!listing.price || Number(listing.price) <= 0) {
      notify("Please enter a valid price.");
      return;
    }

    if (!listing.location.trim()) {
      notify("Please select your location.");
      return;
    }

    if (!listing.description.trim()) {
      notify("Please describe your product.");
      return;
    }

    if (!imageFile) {
      notify("Please upload a product photo.");
      return;
    }

    if (
      listing.type === "rent" &&
      (listing.deposit === "" ||
        Number(listing.deposit) < 0 ||
        !Number.isFinite(Number(listing.deposit)))
    ) {
      notify("Please enter a valid rental security deposit.");
      return;
    }

    if (!listing.phone.trim()) {
      notify("Please enter your phone number so buyers can contact you.");
      return;
    }

    if (!Array.isArray(listing.paymentMethods) || listing.paymentMethods.length === 0) {
      notify("Please select at least one payment method.");
      return;
    }

    setSellLoading(true);

    try {
      const imageUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(reader.result);

        reader.onerror = () => {
          reject(new Error("Could not read image."));
        };

        reader.readAsDataURL(imageFile);
      });

      const response = await fetch(`${API}/api/items`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          ...listing,
          title: listing.title.trim(),
          description: listing.description.trim(),
          price: Number(listing.price),
          deposit:
            listing.type === "rent"
              ? Number(listing.deposit)
              : 0,
          imageUrl
        })
      });

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(
          data.message || "Could not create listing."
        );
      }

      if (!data.item) {
        throw new Error(
          "The server did not return the new listing."
        );
      }

      setItems((previous) => [data.item, ...previous]);

      setMyItems((previous) => [
        data.item,
        ...previous
      ]);

      setSellOpen(false);
      setListing(emptyListing);
      setImageFile(null);
      setImagePreview("");

      notify("Your item has been listed successfully!");

      document.getElementById("shop")?.scrollIntoView({
        behavior: "smooth"
      });
    } catch (err) {
      console.error("Publish listing failed:", err);
      notify(err.message || "Could not publish your listing.");
    } finally {
      setSellLoading(false);
    }
  }

  // OPEN CHECKOUT FOR A LISTING
  function openCheckout(item) {
    if (!item) return;
    if (!user || !token) {
      setSelectedItem(null);
      openAuth("login");
      notify("Please log in before placing an order.");
      return;
    }

    if (String(item.ownerId) === String(user.id)) {
      notify("You cannot order your own listing.");
      return;
    }

    const methods = Array.isArray(item.paymentMethods) && item.paymentMethods.length
      ? item.paymentMethods
      : ["cod"];

    setCheckoutItem(item);
    setCheckoutForm({
      phone: user.phone || "",
      address: user.address || "",
      paymentMethod: methods.includes("cod") ? "cod" : methods[0]
    });
    setSelectedItem(null);
  }

  // PLACE ORDER
  async function handlePlaceOrder(event) {
    event.preventDefault();
    if (!checkoutItem || !token) {
      notify("Please log in to place your order.");
      return;
    }

    if (!checkoutForm.phone.trim() || !checkoutForm.address.trim()) {
      notify("Please enter your phone number and delivery address.");
      return;
    }

    setOrderLoading(true);
    try {
      const response = await fetch(`${API}/api/orders`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          itemId: checkoutItem.id || checkoutItem._id,
          paymentMethod: checkoutForm.paymentMethod,
          address: checkoutForm.address.trim(),
          phone: checkoutForm.phone.trim()
        })
      });
      const data = await readResponse(response);
      if (!response.ok) throw new Error(data.message || "Could not place your order.");

      // Online gateways return a hosted checkout URL. Redirect only when
      // the backend has successfully created the order and supplied that URL.
      if (data.paymentUrl) {
        setCheckoutItem(null);
        window.location.assign(data.paymentUrl);
        return;
      }

      setCheckoutItem(null);
      setCheckoutForm({ phone: "", address: "", paymentMethod: "cod" });

      if (checkoutForm.paymentMethod === "cod") {
        notify("Order placed! The seller will contact you to confirm delivery.");
      } else if (checkoutForm.paymentMethod === "bank_transfer") {
        notify("Order created. Bank transfer is awaiting manual verification; it has not been marked as paid.");
      } else {
        throw new Error(data.message || "The payment gateway did not return a checkout URL. Please check your server payment configuration.");
      }
    } catch (err) {
      notify(err.message || "Could not place your order.");
    } finally {
      setOrderLoading(false);
    }
  }

  // CALL THE SELLER
  function handleCallSeller(item) {
    const phone = item?.phone || item?.sellerPhone || item?.ownerPhone;
    if (!phone) {
      notify("The seller has not added a phone number for this listing.");
      return;
    }
    const dialable = String(phone).replace(/[^0-9+]/g, "");
    window.location.href = `tel:${dialable}`;
  }

  // DELETE LISTING
  async function handleDeleteItem(item) {
    const itemId = item.id || item._id;

    if (!itemId) {
      notify("Product ID is missing.");
      return;
    }

    const confirmed = window.confirm(
      `Are you sure you want to delete "${item.title}"?`
    );

    if (!confirmed) return;

    if (!token) {
      notify("Your session has expired. Please log in again.");
      return;
    }

    try {
      const response = await fetch(
        `${API}/api/items/${encodeURIComponent(itemId)}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to delete item."
        );
      }

      setItems((previous) =>
        previous.filter(
          (product) =>
            String(product.id || product._id) !==
            String(itemId)
        )
      );

      setMyItems((previous) =>
        previous.filter(
          (product) =>
            String(product.id || product._id) !==
            String(itemId)
        )
      );

      setSelectedItem((previous) =>
        previous &&
        String(previous.id || previous._id) ===
          String(itemId)
          ? null
          : previous
      );

      notify("Item deleted successfully!");
    } catch (err) {
      console.error("Delete listing failed:", err);
      notify(err.message || "Something went wrong.");
    }
  }

  // OPEN LOGIN OR REGISTER
  function openAuth(mode) {
    setAuthMode(mode);
    setAuthForm(emptyAuth);
    setAuthOpen(true);
  }

  // OPEN MY LISTINGS
  async function openListings() {
    if (!user || !token) {
      openAuth("login");
      return;
    }

    await fetchMyItems();

    setShowMyListings(true);

    setTimeout(() => {
      document.getElementById("my-listings")?.scrollIntoView({
        behavior: "smooth"
      });
    }, 100);
  }

  // RESET SHOP FILTERS
  function resetFilters() {
    setSearch("");
    setTypeFilter("all");
    setCategoryFilter("all");
    setLocationFilter("all");
    setSortBy("newest");
  }

  return (
    <div className="app">

      {/* ANNOUNCEMENT */}
      <div className="announcement">
        MADE FOR NEPAL · WORN WITH LOVE
        <span> Fashion for a new generation.</span>
      </div>

      {/* NAVBAR */}
      <header className="navbar">
        <a href="#home" className="logo">
          CLOTH<span>.</span>
        </a>

        <nav className="nav-links">
          <a href="#home">Home</a>
          <a href="#shop">Shop</a>
          <a href="#categories">Collections</a>
          <a href="#about">Our Story</a>
          <a href="#contact">Contact</a>
        </nav>

        <div className="nav-actions">
          {user ? (
            <>
              <button
                className="login-btn"
                onClick={openListings}
              >
                My listings
              </button>

              <button
                className="login-btn messages-nav-button"
                onClick={openMessages}
              >
                Messages{conversations.some(entry => entry.unreadCount > 0) ? ` (${conversations.reduce((sum, entry) => sum + (entry.unreadCount || 0), 0)})` : ""}
              </button>

              <button
                className="sell-btn"
                onClick={openSellForm}
              >
                + Sell an item
              </button>

              <button
                className="login-btn"
                onClick={handleLogout}
              >
                Logout
              </button>
            </>
          ) : (
            <>
              <button
                className="login-btn"
                onClick={openMessages}
              >
                Messages
              </button>
              <button
                className="login-btn"
                onClick={() => openAuth("login")}
              >
                Login
              </button>

              <button
                className="sell-btn"
                onClick={() => openAuth("register")}
              >
                Join CLOTH
              </button>
            </>
          )}
        </div>
      </header>

      <main>

        {/* HERO */}
        <section className="hero" id="home">
          <div className="hero-content">
            <div className="hero-label">
              <span></span>
              A MORE CONSCIOUS WAY TO DRESS
            </div>

            <h1>
              Nepali fashion,
              <br />
              <em>reimagined.</em>
            </h1>

            <p className="hero-description">
              Discover pre-loved Nepali fashion, explore local
              clothing brands, rent beautiful traditional outfits
              and give your wardrobe a new story.
            </p>

            <a href="#shop" className="text-link">
              Explore the collection →
            </a>

            <div className="hero-stats">
              <div>
                <strong>01</strong>
                <span>Shop mindfully</span>
              </div>

              <div>
                <strong>02</strong>
                <span>Rent beautifully</span>
              </div>

              <div>
                <strong>03</strong>
                <span>Sell consciously</span>
              </div>
            </div>
          </div>

          <div className="hero-visual">
            <img
              src="https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=1000&q=85"
              alt="Fashion collection"
            />

            <div className="hero-image-tag">
              <span>THE SECOND LIFE EDIT</span>
              <strong>Wear what matters.</strong>
            </div>

            <div className="floating-note">
              <span>✳</span>
              Better fashion choices
            </div>
          </div>
        </section>

        {/* FEATURES */}
        <section className="features">
          <div>
            <span>01 /</span>
            <strong>Pre-loved finds</strong>
            <p>Discover unique pieces.</p>
          </div>

          <div>
            <span>02 /</span>
            <strong>Fashion rental</strong>
            <p>Wear more, own less.</p>
          </div>

          <div>
            <span>03 /</span>
            <strong>Give & resell</strong>
            <p>Pass your style forward.</p>
          </div>

          <div>
            <span>04 /</span>
            <strong>Conscious choices</strong>
            <p>Make fashion meaningful.</p>
          </div>
        </section>

        {/* CATEGORIES */}
        <section className="categories" id="categories">
          <div className="section-heading">
            <div>
              <p className="eyebrow">CURATED FOR YOU</p>
              <h2>Explore the collections.</h2>
            </div>

            <a href="#shop" className="text-link">
              View everything →
            </a>
          </div>

          <div className="category-grid">
            <a
              href="#shop"
              className="category-card category-one"
              onClick={() => {
                setTypeFilter("sale");
                setCategoryFilter("all");
              }}
            >
              <img
                src="https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=800&q=80"
                alt="Pre-loved fashion"
              />

              <div>
                <span>01 / THE PRE-LOVED EDIT</span>
                <h3>Thrift & discover</h3>
                <span className="category-arrow">↗</span>
              </div>
            </a>

            <a
              href="#shop"
              className="category-card category-two"
              onClick={() => {
                setTypeFilter("rent");
                setCategoryFilter("all");
              }}
            >
              <img
                src="https://images.unsplash.com/photo-1539109136881-3be0616acf4b?auto=format&fit=crop&w=800&q=80"
                alt="Rental fashion"
              />

              <div>
                <span>02 / THE RENTAL EDIT</span>
                <h3>Rent & repeat</h3>
                <span className="category-arrow">↗</span>
              </div>
            </a>
          </div>
        </section>

        {/* SHOP */}
        <section className="shop-section" id="shop">
          <div className="section-heading shop-heading">
            <div>
              <p className="eyebrow">THE CLOTH COLLECTION</p>
              <h2>Find your next favourite.</h2>

              <p className="section-subtitle">
                Good style doesn't always need to be brand new.
              </p>
            </div>

            <span className="item-count">
              {filteredItems.length} PIECES
            </span>
          </div>

          {/* SEARCH */}
          <div className="shop-toolbar">
            <div className="filter-buttons">
              {["all", "sale", "rent"].map((type) => (
                <button
                  key={type}
                  className={
                    typeFilter === type ? "filter-active" : ""
                  }
                  onClick={() => setTypeFilter(type)}
                >
                  {type === "all"
                    ? "All pieces"
                    : type === "sale"
                    ? "Thrift"
                    : "For rent"}
                </button>
              ))}
            </div>

            <div className="search-box">
              <span>⌕</span>

              <input
                type="text"
                placeholder="Search name, category or location..."
                value={search}
                onChange={(event) =>
                  setSearch(event.target.value)
                }
              />

              {search && (
                <button
                  className="clear-search"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                >
                  ×
                </button>
              )}
            </div>
          </div>

          {/* ADVANCED FILTERS */}
          <div className="advanced-filters">
            <label>
              Category
              <select
                value={categoryFilter}
                onChange={(event) =>
                  setCategoryFilter(event.target.value)
                }
              >
                <option value="all">All categories</option>
                <option value="Traditional">Traditional</option>
                <option value="Party Wear">Party Wear</option>
                <option value="Streetwear">Streetwear</option>
                <option value="Casual Wear">Casual Wear</option>
                <option value="Formal Wear">Formal Wear</option>
                <option value="Accessories">Accessories</option>
                <option value="Other">Other</option>
              </select>
            </label>

            <label>
              Location
              <select
                value={locationFilter}
                onChange={(event) =>
                  setLocationFilter(event.target.value)
                }
              >
                <option value="all">All locations</option>
                <option value="Kathmandu">Kathmandu</option>
                <option value="Lalitpur">Lalitpur</option>
                <option value="Bhaktapur">Bhaktapur</option>
                <option value="Pokhara">Pokhara</option>
                <option value="Chitwan">Chitwan</option>
                <option value="Butwal">Butwal</option>
                <option value="Biratnagar">Biratnagar</option>
                <option value="Dharan">Dharan</option>
                <option value="Other">Other</option>
              </select>
            </label>

            <label>
              Sort by
              <select
                value={sortBy}
                onChange={(event) =>
                  setSortBy(event.target.value)
                }
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="price-low">Price: Low to high</option>
                <option value="price-high">Price: High to low</option>
              </select>
            </label>

            <button
              type="button"
              className="reset-btn"
              onClick={resetFilters}
            >
              Reset filters
            </button>
          </div>

          {loading ? (
            <div className="status-message">
              <div className="loader"></div>
              <p>Curating your collection...</p>
            </div>
          ) : error ? (
            <div className="status-message error-state">
              <h3>Something went wrong.</h3>
              <p>{error}</p>

              <button
                className="hero-btn"
                onClick={fetchItems}
              >
                Try again
              </button>
            </div>
          ) : filteredItems.length > 0 ? (
            <div className="product-grid">
              {filteredItems.map((item) => (
                <ProductCard
                  key={item._id || item.id}
                  item={item}
                  onView={() => setSelectedItem(item)}
                  onContact={handleContactSeller}
                />
              ))}
            </div>
          ) : (
            <div className="status-message empty-state">
              <span>✳</span>
              <h3>No pieces found.</h3>
              <p>
                Try another search or explore a different collection.
              </p>

              <button
                className="reset-btn"
                onClick={resetFilters}
              >
                Explore all pieces
              </button>
            </div>
          )}
        </section>

        {/* MY LISTINGS */}
        {showMyListings && (
          <section
            className="my-listings-section"
            id="my-listings"
          >
            <div className="section-heading">
              <div>
                <p className="eyebrow">YOUR CLOSET</p>
                <h2>My listings.</h2>

                <p className="section-subtitle">
                  Items you have shared with the CLOTH community.
                </p>
              </div>

              <button
                className="login-btn"
                onClick={() => setShowMyListings(false)}
              >
                Close
              </button>
            </div>

            {myItems.length > 0 ? (
              <div className="product-grid">
                {myItems.map((item) => (
                  <div
                    className="my-listing-card"
                    key={item.id || item._id}
                  >
                    <ProductCard
                      item={item}
                      onView={() => setSelectedItem(item)}
                      onContact={handleContactSeller}
                    />

                    <div className="listing-management">
                      <span className="listing-status">
                        YOUR LISTING
                      </span>

                      <button
                        type="button"
                        className="delete-listing-btn"
                        onClick={() => handleDeleteItem(item)}
                      >
                        ✕ Delete listing
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="status-message empty-state">
                <h3>You haven't listed anything yet.</h3>
                <p>Give your wardrobe a second life.</p>

                <button
                  className="sell-btn"
                  onClick={openSellForm}
                >
                  + List your first item
                </button>
              </div>
            )}
          </section>
        )}

        {/* ABOUT */}
        <section className="about-section" id="about">
          <div className="about-image">
            <img
              src="https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=900&q=85"
              alt="Thoughtful fashion collection"
            />
          </div>

          <div className="about-content">
            <p className="eyebrow">MORE THAN JUST FASHION</p>

            <h2>
              Every piece
              <br />
              deserves <em>another story.</em>
            </h2>

            <p>
              CLOTH is a space where fashion gets a second life.
              Discover pre-loved clothing, rent special outfits,
              and pass your favourite pieces to someone new.
            </p>

            <a href="#shop" className="hero-btn">
              Discover CLOTH ↗
            </a>
          </div>
        </section>

        {/* CONTACT US */}
        <section className="contact-section" id="contact">
          <div className="contact-heading">
            <p className="eyebrow">WE'RE HERE TO HELP</p>
            <h2>Let's talk <em>fashion.</em></h2>
            <p>
              Have a question about an item, a rental, selling with CLOTH,
              or your account? Send our team a message.
            </p>
            <div className="contact-details">
              <div>
                <span>EMAIL</span>
                <a href="mailto:support@cloth.app">support@cloth.app</a>
              </div>
              <div>
                <span>BASED IN</span>
                <strong>Kathmandu, Nepal</strong>
              </div>
              <div>
                <span>COMMUNITY</span>
                <strong>Made for Nepal · Worn with love</strong>
              </div>
            </div>
          </div>

          <form className="contact-form" onSubmit={handleContactSubmit}>
            <label>
              Your name
              <input
                type="text"
                value={contactForm.name}
                onChange={(event) =>
                  setContactForm({ ...contactForm, name: event.target.value })
                }
                placeholder="Enter your name"
                required
              />
            </label>

            <label>
              Email address
              <input
                type="email"
                value={contactForm.email}
                onChange={(event) =>
                  setContactForm({ ...contactForm, email: event.target.value })
                }
                placeholder="you@example.com"
                required
              />
            </label>

            <label>
              Subject
              <input
                type="text"
                value={contactForm.subject}
                onChange={(event) =>
                  setContactForm({ ...contactForm, subject: event.target.value })
                }
                placeholder="How can we help?"
                required
              />
            </label>

            <label>
              Message
              <textarea
                rows="5"
                value={contactForm.message}
                onChange={(event) =>
                  setContactForm({ ...contactForm, message: event.target.value })
                }
                placeholder="Write your message here..."
                required
              />
            </label>

            <button className="sell-btn feature-submit" type="submit">
              Prepare message →
            </button>
            <small>
              This opens your email app. Your message is not sent directly from the website.
            </small>
          </form>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="footer">
        <div className="footer-main">
          <div className="footer-brand-block">
            <a href="#home" className="footer-logo">
              CLOTH<span>.</span>
            </a>
            <p className="footer-tagline">
              Fashion deserves another life.
              <br />
              नेपाली फेसन, नयाँ पहिचान।
            </p>
            <a className="footer-email" href="mailto:support@cloth.app">
              support@cloth.app
            </a>
          </div>

          <div className="footer-column">
            <h3>Explore</h3>
            <a href="#home">Home</a>
            <a href="#shop">Shop all</a>
            <a href="#categories">Collections</a>
            <a href="#about">Our story</a>
          </div>

          <div className="footer-column">
            <h3>Marketplace</h3>
            <a href="#shop" onClick={() => setTypeFilter("sale")}>Thrift & buy</a>
            <a href="#shop" onClick={() => setTypeFilter("rent")}>Rent an outfit</a>
            <button type="button" onClick={openSellForm}>Sell an item</button>
            <button type="button" onClick={openListings}>My listings</button>
          </div>

          <div className="footer-column">
            <h3>Customer care</h3>
            <a href="#contact">Contact us</a>
            <a href="mailto:support@cloth.app?subject=Order%20support">Order support</a>
            <a href="mailto:support@cloth.app?subject=Rental%20enquiry">Rental enquiries</a>
            <span>Kathmandu, Nepal</span>
          </div>
        </div>

        <div className="footer-payment-note">
          <span>PAYMENT OPTIONS</span>
          <p>eSewa · Khalti · Fonepay / QR · Cash on Delivery</p>
          <small>Gateway availability depends on the server configuration and approved merchant credentials. Bank / QR transfers require manual verification.</small>
        </div>

        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} CLOTH.APP. All rights reserved.</span>
          <span>Wear it. Love it. Pass it on.</span>
        </div>
      </footer>

      {/* LOGIN / REGISTER MODAL */}
      {authOpen && (
        <div
          className="feature-overlay"
          onClick={() => setAuthOpen(false)}
        >
          <div
            className="feature-modal auth-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="feature-close"
              onClick={() => setAuthOpen(false)}
              aria-label="Close"
            >
              ×
            </button>

            <p className="eyebrow">WELCOME TO CLOTH</p>

            <h2>
              {authMode === "login"
                ? "Welcome back."
                : "Create your account."}
            </h2>

            <p className="feature-intro">
              One account to discover, rent and sell fashion.
            </p>

            <form
              onSubmit={handleAuthSubmit}
              className="feature-form"
            >
              {authMode === "register" && (
                <label>
                  Full name

                  <input
                    type="text"
                    placeholder="Your name"
                    value={authForm.name}
                    onChange={(event) =>
                      setAuthForm({
                        ...authForm,
                        name: event.target.value
                      })
                    }
                    required
                  />
                </label>
              )}

              <label>
                Email address

                <input
                  type="email"
                  placeholder="you@example.com"
                  value={authForm.email}
                  onChange={(event) =>
                    setAuthForm({
                      ...authForm,
                      email: event.target.value
                    })
                  }
                  required
                />
              </label>

              <label>
                Password

                <input
                  type="password"
                  placeholder="At least 8 characters"
                  minLength="8"
                  value={authForm.password}
                  onChange={(event) =>
                    setAuthForm({
                      ...authForm,
                      password: event.target.value
                    })
                  }
                  required
                />
              </label>

              <button
                className="sell-btn feature-submit"
                type="submit"
                disabled={authLoading}
              >
                {authLoading
                  ? "Please wait..."
                  : authMode === "login"
                  ? "Login to CLOTH"
                  : "Create account"}
              </button>
            </form>

            <p className="auth-switch">
              {authMode === "login"
                ? "New to CLOTH?"
                : "Already have an account?"}

              <button
                type="button"
                onClick={() =>
                  setAuthMode(
                    authMode === "login" ? "register" : "login"
                  )
                }
              >
                {authMode === "login"
                  ? " Create account"
                  : " Login"}
              </button>
            </p>
          </div>
        </div>
      )}

      {/* SELL ITEM MODAL */}
      {sellOpen && (
        <div
          className="feature-overlay"
          onClick={() => {
            if (!sellLoading) setSellOpen(false);
          }}
        >
          <div
            className="feature-modal sell-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="feature-close"
              onClick={() => {
                if (!sellLoading) setSellOpen(false);
              }}
              aria-label="Close"
            >
              ×
            </button>

            <p className="eyebrow">
              GIVE YOUR CLOTHES ANOTHER LIFE
            </p>

            <h2>List an item.</h2>

            <p className="feature-intro">
              Add your details and share your piece with the community.
            </p>

            <form
              onSubmit={handleSellSubmit}
              className="feature-form"
            >
              <label>
                Item title

                <input
                  type="text"
                  placeholder="e.g. Elegant Red Party Dress"
                  value={listing.title}
                  onChange={(event) =>
                    setListing({
                      ...listing,
                      title: event.target.value
                    })
                  }
                  required
                />
              </label>

              <div className="feature-form-row">
                <label>
                  Listing type

                  <select
                    value={listing.type}
                    onChange={(event) =>
                      setListing({
                        ...listing,
                        type: event.target.value,
                        deposit:
                          event.target.value === "sale"
                            ? ""
                            : listing.deposit
                      })
                    }
                  >
                    <option value="sale">Thrift / Sale</option>
                    <option value="rent">For rent</option>
                  </select>
                </label>

                <label>
                  Category

                  <select
                    value={listing.category}
                    onChange={(event) =>
                      setListing({
                        ...listing,
                        category: event.target.value
                      })
                    }
                  >
                    <option>Traditional</option>
                    <option>Party Wear</option>
                    <option>Streetwear</option>
                    <option>Casual Wear</option>
                    <option>Formal Wear</option>
                    <option>Accessories</option>
                    <option>Other</option>
                  </select>
                </label>
              </div>

              <div className="feature-form-row">
                <label>
                  {listing.type === "rent"
                    ? "Rental price per day (NPR)"
                    : "Selling price (NPR)"}

                  <input
                    type="number"
                    min="1"
                    step="1"
                    placeholder="e.g. 1500"
                    value={listing.price}
                    onChange={(event) =>
                      setListing({
                        ...listing,
                        price: event.target.value
                      })
                    }
                    required
                  />
                  <small>
                    {listing.type === "rent"
                      ? "Amount charged for each rental day."
                      : "Total price for this item."}
                  </small>
                </label>

                <label>
                  Size

                  <select
                    value={listing.size}
                    onChange={(event) =>
                      setListing({
                        ...listing,
                        size: event.target.value
                      })
                    }
                  >
                    <option>XS</option>
                    <option>S</option>
                    <option>M</option>
                    <option>L</option>
                    <option>XL</option>
                    <option>XXL</option>
                    <option>Free Size</option>
                  </select>
                </label>
              </div>

              <label>
                Product condition

                <select
                  value={listing.condition}
                  onChange={(event) =>
                    setListing({
                      ...listing,
                      condition: event.target.value
                    })
                  }
                >
                  <option>New</option>
                  <option>Like New</option>
                  <option>Very Good</option>
                  <option>Good</option>
                  <option>Fair</option>
                </select>
              </label>

              <label>
                Your location

                <select
                  value={listing.location}
                  onChange={(event) =>
                    setListing({
                      ...listing,
                      location: event.target.value
                    })
                  }
                  required
                >
                  <option>Kathmandu</option>
                  <option>Lalitpur</option>
                  <option>Bhaktapur</option>
                  <option>Pokhara</option>
                  <option>Chitwan</option>
                  <option>Butwal</option>
                  <option>Biratnagar</option>
                  <option>Dharan</option>
                  <option>Other</option>
                </select>
              </label>

              <label>
                Seller phone number
                <input
                  type="tel"
                  value={listing.phone}
                  onChange={(event) =>
                    setListing({ ...listing, phone: event.target.value })
                  }
                  placeholder="e.g. 98XXXXXXXX"
                  required
                />
                <small>Buyers can use this number to call you about the item.</small>
              </label>

              <fieldset className="payment-method-options">
                <legend>Payment methods you accept</legend>
                {[
                  ["cod", "Cash on Delivery"],
                  ["esewa", "eSewa"],
                  ["khalti", "Khalti"],
                  ["bank_transfer", "Bank Transfer / QR"]
                ].map(([value, label]) => (
                  <label key={value}>
                    <input
                      type="checkbox"
                      checked={listing.paymentMethods.includes(value)}
                      onChange={(event) => {
                        const current = listing.paymentMethods || [];
                        const next = event.target.checked
                          ? [...current, value]
                          : current.filter((method) => method !== value);
                        setListing({ ...listing, paymentMethods: next });
                      }}
                    />
                    {label}
                  </label>
                ))}
                <small>Select at least one payment method.</small>
              </fieldset>

              {listing.type === "rent" && (
                <label>
                  Security deposit (NPR)

                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder="e.g. 2000"
                    value={listing.deposit}
                    onChange={(event) =>
                      setListing({
                        ...listing,
                        deposit: event.target.value
                      })
                    }
                    required
                  />

                  <small>
                    Refundable deposit, subject to your rental agreement.
                  </small>
                </label>
              )}

              <label>
                Product description

                <textarea
                  rows="4"
                  placeholder="Describe the colour, fabric, condition, measurements and other details..."
                  value={listing.description}
                  onChange={(event) =>
                    setListing({
                      ...listing,
                      description: event.target.value
                    })
                  }
                  required
                />
              </label>

              <label>
                Product photo (maximum 5 MB)

                <input
                  id="listing-photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleImageChange}
                  required
                />

                <small>
                  Upload a clear photo of the actual clothing item.
                  JPG, PNG and WEBP are supported.
                </small>
              </label>

              {imagePreview && (
                <div className="image-preview-box">
                  <img
                    src={imagePreview}
                    alt="Product preview"
                    className="listing-image-preview"
                  />

                  <button
                    type="button"
                    className="login-btn"
                    onClick={removeImage}
                  >
                    Remove photo
                  </button>
                </div>
              )}

              <button
                className="sell-btn feature-submit"
                type="submit"
                disabled={sellLoading}
              >
                {sellLoading
                  ? "Publishing..."
                  : "Publish listing"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* IN-APP MESSAGES */}
      {messagesOpen && (
        <div className="modal-overlay messages-overlay" onClick={() => setMessagesOpen(false)}>
          <section className="messages-modal" onClick={event => event.stopPropagation()}>
            <header className="messages-header">
              <div>
                <p className="eyebrow">CLOTH COMMUNITY</p>
                <h2>Your messages</h2>
              </div>
              <button className="modal-close" onClick={() => setMessagesOpen(false)} aria-label="Close messages">×</button>
            </header>
            <div className="messages-layout">
              <aside className="conversation-list">
                <div className="conversation-list-title">INBOX</div>
                {conversations.length ? conversations.map(conversation => (
                  <button
                    type="button"
                    key={conversation.id}
                    className={`conversation-entry ${activeConversation?.id === conversation.id ? "active" : ""}`}
                    onClick={() => selectConversation(conversation)}
                  >
                    <span className="conversation-avatar">{(conversation.otherName || "C").charAt(0).toUpperCase()}</span>
                    <span className="conversation-entry-copy">
                      <strong>{conversation.otherName || "CLOTH member"}</strong>
                      <small>{conversation.itemTitle}</small>
                      <small className="conversation-preview">{conversation.lastMessage || "Start a conversation"}</small>
                    </span>
                    {conversation.unreadCount > 0 && <span className="unread-count">{conversation.unreadCount}</span>}
                  </button>
                )) : <p className="messages-empty">No conversations yet. Open a listing and choose Contact seller to start chatting.</p>}
              </aside>
              <section className="chat-panel">
                {activeConversation ? (
                  <>
                    <div className="chat-topbar">
                      <div>
                        <strong>{activeConversation.otherName || (String(activeConversation.buyerId) === String(user?.id) ? activeConversation.sellerName : activeConversation.buyerName)}</strong>
                        <small>About: {activeConversation.itemTitle}</small>
                      </div>
                      <span className="chat-online-label">CLOTH.APP CHAT</span>
                    </div>
                    <div className="chat-messages" aria-live="polite">
                      {messagesLoading && !chatMessages.length ? <p className="messages-empty">Loading conversation…</p> : null}
                      {!messagesLoading && !chatMessages.length ? <p className="messages-empty">Say hello and start the conversation.</p> : null}
                      {chatMessages.map(message => {
                        const ownMessage = String(message.senderId) === String(user?.id);
                        return (
                          <div key={message.id} className={`chat-message-row ${ownMessage ? "own" : "theirs"}`}>
                            <div className="chat-bubble">
                              <p>{message.text}</p>
                              <time>{new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <form className="chat-compose" onSubmit={handleSendMessage}>
                      <input
                        value={messageText}
                        onChange={event => setMessageText(event.target.value)}
                        placeholder="Write a message…"
                        maxLength={2000}
                        aria-label="Write a message"
                      />
                      <button className="sell-btn" type="submit" disabled={!messageText.trim() || messageSending}>
                        {messageSending ? "Sending…" : "Send ↗"}
                      </button>
                    </form>
                  </>
                ) : (
                  <div className="chat-placeholder">
                    <span>✉</span>
                    <h3>Your CLOTH conversations</h3>
                    <p>Choose a conversation to chat with a buyer or seller. Messages stay inside CLOTH.APP.</p>
                  </div>
                )}
              </section>
            </div>
          </section>
        </div>
      )}

      {/* CHECKOUT MODAL */}
      {checkoutItem && (
        <div className="feature-overlay" onClick={() => !orderLoading && setCheckoutItem(null)}>
          <div className="feature-modal sell-modal" onClick={(event) => event.stopPropagation()}>
            <button className="feature-close" onClick={() => !orderLoading && setCheckoutItem(null)} aria-label="Close checkout">×</button>
            <p className="eyebrow">CLOTH SECURE CHECKOUT</p>
            <h2>Complete your order.</h2>
            <p className="feature-intro">{checkoutItem.title} · {formatPrice(checkoutItem.price)}{checkoutItem.type === "rent" ? " / day" : ""}</p>
            {checkoutItem.type === "rent" && <p>Rental security deposit: {formatPrice(checkoutItem.deposit)}</p>}
            <form className="feature-form" onSubmit={handlePlaceOrder}>
              <label>
                Your phone number
                <input type="tel" value={checkoutForm.phone} onChange={(event) => setCheckoutForm({ ...checkoutForm, phone: event.target.value })} placeholder="98XXXXXXXX" required />
              </label>
              <label>
                Delivery / pickup address
                <textarea rows="3" value={checkoutForm.address} onChange={(event) => setCheckoutForm({ ...checkoutForm, address: event.target.value })} placeholder="Your full address and preferred delivery details" required />
              </label>
              <label>
                Payment method
                <select value={checkoutForm.paymentMethod} onChange={(event) => setCheckoutForm({ ...checkoutForm, paymentMethod: event.target.value })}>
                  {(Array.isArray(checkoutItem.paymentMethods) && checkoutItem.paymentMethods.length ? checkoutItem.paymentMethods : ["cod"]).map((method) => (
                    <option key={method} value={method}>
                      {{ cod: "Cash on Delivery", esewa: "eSewa", khalti: "Khalti", bank_transfer: "Bank Transfer / QR" }[method] || method}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                {checkoutForm.paymentMethod === "cod"
                  ? "Pay the seller when your order is delivered."
                  : checkoutForm.paymentMethod === "bank_transfer"
                  ? "Bank transfer / QR payments require manual verification. Do not treat an uploaded receipt as proof of payment."
                  : `You will be redirected to the official ${checkoutForm.paymentMethod === "esewa" ? "eSewa" : "Khalti"} checkout page to complete payment securely.`}
              </small>
              <button className="sell-btn feature-submit" type="submit" disabled={orderLoading || paymentChecking}>
                {orderLoading
                  ? "Preparing checkout…"
                  : checkoutForm.paymentMethod === "cod"
                  ? "Place order"
                  : checkoutForm.paymentMethod === "bank_transfer"
                  ? "Submit order"
                  : `Continue to ${checkoutForm.paymentMethod === "esewa" ? "eSewa" : "Khalti"}`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* PRODUCT DETAILS MODAL */}
      {selectedItem && (
        <div
          className="modal-overlay"
          onClick={() => setSelectedItem(null)}
        >
          <div
            className="product-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setSelectedItem(null)}
            >
              ×
            </button>

            <div className="modal-image">
              {selectedItem.imageUrl || selectedItem.image ? (
                <img
                  src={
                    selectedItem.imageUrl || selectedItem.image
                  }
                  alt={selectedItem.title}
                />
              ) : (
                <span>{selectedItem.emoji || "👗"}</span>
              )}
            </div>

            <div className="modal-content">
              <p className="eyebrow">
                {selectedItem.type === "rent"
                  ? "AVAILABLE FOR RENT"
                  : "PRE-LOVED"}
              </p>

              <h2>{selectedItem.title}</h2>

              <p className="modal-category">
                {selectedItem.category || "Fashion"}
              </p>

              <p className="modal-price">
                {formatPrice(selectedItem.price)}
                {selectedItem.type === "rent"
                  ? " / day"
                  : " / item"}
              </p>

              <p>
                Size: {selectedItem.size || "Not specified"}
              </p>

              <p>
                Condition: {selectedItem.condition || "Not specified"}
              </p>

              <p>
                Location: {selectedItem.location || "Not provided"}
              </p>

              {selectedItem.type === "rent" && (
                <p>
                  Security deposit: {formatPrice(selectedItem.deposit)}
                </p>
              )}

              {selectedItem.ownerName && (
                <p>Listed by: {selectedItem.ownerName}</p>
              )}

              <p>Seller phone: {selectedItem.phone || selectedItem.sellerPhone || selectedItem.ownerPhone || "Not provided"}</p>
              <p>Accepted payment: {(Array.isArray(selectedItem.paymentMethods) && selectedItem.paymentMethods.length ? selectedItem.paymentMethods : ["cod"]).map((method) => ({ cod: "Cash on Delivery", esewa: "eSewa", khalti: "Khalti", bank_transfer: "Bank Transfer / QR" }[method] || method)).join(" · ")}</p>

              <p className="modal-description">
                {selectedItem.description ||
                  "A unique piece waiting for its next owner."}
              </p>

              <div className="modal-actions-group">
                <button
                  className="login-btn modal-action"
                  type="button"
                  onClick={() => handleCallSeller(selectedItem)}
                >
                  Call seller
                </button>
                <button
                  className="login-btn modal-action"
                  type="button"
                  onClick={() => handleContactSeller(selectedItem)}
                >
                  Message seller
                </button>
                {String(selectedItem.ownerId) !== String(user?.id) && (
                  <button
                    className="sell-btn modal-action"
                    type="button"
                    onClick={() => openCheckout(selectedItem)}
                  >
                    Buy / rent now
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* NOTIFICATION */}
      {notice && (
        <div className="toast-message">
          {notice}
        </div>
      )}
    </div>
  );
}

export default App;
