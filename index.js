
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { promisify } = require("util");

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const scrypt = promisify(crypto.scrypt);

const CLIENT_URL = (
  process.env.CLIENT_URL || "http://localhost:5173"
).replace(/\/$/, "");

const API_PUBLIC_URL = (
  process.env.API_PUBLIC_URL || `http://localhost:${PORT}`
).replace(/\/$/, "");

const DATA_FILE = path.join(__dirname, "cloth-data.json");

const PAYMENT_METHODS = [
  "cod",
  "esewa",
  "khalti",
  "bank_transfer"
];

const ESEWA_PRODUCT_CODE = process.env.ESEWA_PRODUCT_CODE || "INTENT";

const ESEWA_BOOK_URL =
  "https://rc-checkout.esewa.com.np/api/client/intent/payment/book";

const ESEWA_STATUS_URL =
  "https://rc-checkout.esewa.com.np/api/client/intent/payment/status";

const KHALTI_BASE_URL =
  process.env.KHALTI_BASE_URL ||
  "https://dev.khalti.com/api/v2";

const KHALTI_INITIATE_URL =
  `${KHALTI_BASE_URL}/epayment/initiate/`;

const KHALTI_LOOKUP_URL =
  `${KHALTI_BASE_URL}/epayment/lookup/`;

app.use(
  cors({
    origin: CLIENT_URL,
    methods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
  })
);

app.use(express.json({ limit: "10mb" }));

// ======================================================
// DATABASE
// ======================================================

function loadData() {
  if (!fs.existsSync(DATA_FILE)) {
    return {
      users: [],
      items: [],
      conversations: [],
      messages: [],
      orders: []
    };
  }

  try {
    const saved = JSON.parse(
      fs.readFileSync(DATA_FILE, "utf8")
    );

    return {
      users: Array.isArray(saved.users) ? saved.users : [],
      items: Array.isArray(saved.items) ? saved.items : [],
      conversations: Array.isArray(saved.conversations)
        ? saved.conversations
        : [],
      messages: Array.isArray(saved.messages)
        ? saved.messages
        : [],
      orders: Array.isArray(saved.orders)
        ? saved.orders
        : []
    };
  } catch (error) {
    console.error("Database loading failed:", error);
    throw new Error(
      "Could not read cloth-data.json. Your existing database was not replaced."
    );
  }
}

let database = loadData();

function saveData() {
  const tempFile = `${DATA_FILE}.tmp`;

  fs.writeFileSync(
    tempFile,
    JSON.stringify(database, null, 2),
    "utf8"
  );

  fs.renameSync(tempFile, DATA_FILE);
}

// ======================================================
// GENERAL HELPERS
// ======================================================

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone || ""
  };
}

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function validPhone(phone) {
  return typeof phone === "string" &&
    /^[0-9+\-\s()]{7,20}$/.test(phone.trim());
}
function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone || ""
  };
}
function normalizePaymentMethods(methods) {
  if (!Array.isArray(methods)) {
    return ["cod"];
  }

  return [
    ...new Set(
      methods.filter(method =>
        PAYMENT_METHODS.includes(method)
      )
    )
  ];
}

function getItemId(item) {
  return String(item?.id || item?._id || "");
}

function getOrderForUser(order, userId) {
  return (
    String(order.buyerId) === String(userId) ||
    String(order.sellerId) === String(userId)
  );
}

function findOrder(orderId) {
  return database.orders.find(
    order => String(order.id) === String(orderId)
  );
}

function signEsewa(fields, secret) {
  const message = fields
    .map(([key, value]) => `${key}=${value}`)
    .join(",");

  return crypto
    .createHmac("sha256", secret)
    .update(message)
    .digest("base64");
}

function safeSignatureEqual(received, expected) {
  if (
    typeof received !== "string" ||
    typeof expected !== "string"
  ) {
    return false;
  }

  const a = Buffer.from(received);
  const b = Buffer.from(expected);

  return (
    a.length === b.length &&
    crypto.timingSafeEqual(a, b)
  );
}

async function gatewayRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(20000)
  });

  const text = await response.text();

  let data;

  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      `Payment gateway returned an invalid response (${response.status}).`
    );
  }

  if (!response.ok) {
    console.error("Payment gateway error:", data);

    throw new Error(
      data.detail ||
      data.error_message ||
      data.message ||
      `Payment gateway request failed (${response.status}).`
    );
  }

  return data;
}

// ======================================================
// AUTHENTICATION
// ======================================================

const sessions = new Map();

async function hashPassword(
  password,
  salt = crypto.randomBytes(16).toString("hex")
) {
  const derivedKey = await scrypt(password, salt, 64);

  return {
    salt,
    hash: derivedKey.toString("hex")
  };
}

async function verifyPassword(password, user) {
  const derivedKey = await scrypt(
    password,
    user.salt,
    64
  );

  const savedHash = Buffer.from(
    user.passwordHash,
    "hex"
  );

  return (
    savedHash.length === derivedKey.length &&
    crypto.timingSafeEqual(savedHash, derivedKey)
  );
}

function createSession(user) {
  const token = crypto.randomBytes(32).toString("hex");

  sessions.set(token, user.id);

  return token;
}

function authenticate(req, res, next) {
  const header = req.headers.authorization || "";

  const token = header.startsWith("Bearer ")
    ? header.slice(7)
    : "";

  const userId = sessions.get(token);

  if (!userId) {
    return res.status(401).json({
      message: "Please log in to continue."
    });
  }

  const user = database.users.find(
    entry => String(entry.id) === String(userId)
  );

  if (!user) {
    sessions.delete(token);

    return res.status(401).json({
      message: "Your session is no longer valid. Please log in again."
    });
  }

  req.user = user;
  req.token = token;

  next();
}

// ======================================================
// SERVER CHECK
// ======================================================

app.get("/", (req, res) => {
  res.json({
    message: "CLOTH.APP API is running."
  });
});

app.get("/api/test", (req, res) => {
  res.json({
    message: "CLOTH.APP API routes are working!"
  });
});

// ======================================================
// REGISTER
// ======================================================

app.post("/api/auth/register", asyncHandler(async (req, res) => {
 const { name, email, password, phone } = req.body;
if (
  !name?.trim() ||
  !email?.trim() ||
  !password ||
  !phone?.trim()
) {
  return res.status(400).json({
    message: "Please complete all required fields."
  });
}
const normalizedPhone = normalizeNepalPhone(phone);

if (!normalizedPhone) {
  return res.status(400).json({
    message: "Enter a valid Nepal mobile number."
  });
}

  if (password.length < 8) {
    return res.status(400).json({
      message: "Password must contain at least 8 characters."
    });
  }

  const normalizedEmail = email.trim().toLowerCase();

  const existingUser = database.users.find(
    user => user.email === normalizedEmail
  );

  if (existingUser) {
    return res.status(409).json({
      message: "An account with this email already exists."
    });
  }

  const passwordData = await hashPassword(password);

  const user = {
    id: crypto.randomUUID(),
    name: name.trim(),
    email: normalizedEmail,
    phone: normalizedPhone,
    salt: passwordData.salt,
    passwordHash: passwordData.hash,
    createdAt: new Date().toISOString()
  };

  database.users.push(user);
  saveData();

  const token = createSession(user);

  res.status(201).json({
    message: "Account created successfully.",
    token,
    user: publicUser(user)
  });
}));

// ======================================================
// LOGIN
// ======================================================

app.post("/api/auth/login", asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email?.trim() || !password) {
    return res.status(400).json({
      message: "Enter your email and password."
    });
  }

  const user = database.users.find(
    entry => entry.email === email.trim().toLowerCase()
  );

  if (!user || !(await verifyPassword(password, user))) {
    return res.status(401).json({
      message: "Incorrect email or password."
    });
  }

  const token = createSession(user);

  res.json({
    message: "Login successful.",
    token,
    user: publicUser(user)
  });
}));

// ======================================================
// CURRENT USER
// ======================================================

app.get("/api/auth/me", authenticate, (req, res) => {
  res.json({
    user: publicUser(req.user)
  });
});

// ======================================================
// LOGOUT
// ======================================================

app.post("/api/auth/logout", authenticate, (req, res) => {
  sessions.delete(req.token);

  res.json({
    message: "Logged out successfully."
  });
});

// ======================================================
// PUBLIC PRODUCT LISTINGS
// ======================================================

app.get("/api/items", (req, res) => {
  const items = database.items.map(
    ({ ownerEmail, sellerEmail, ...item }) => ({
      ...item,
      paymentMethods: normalizePaymentMethods(
        item.paymentMethods
      )
    })
  );

  res.json(items);
});

// ======================================================
// CREATE PRODUCT LISTING
// ======================================================

app.post("/api/items", authenticate, (req, res) => {
  try {
    const {
      title,
      category,
      type,
      price,
      size,
      description,
      imageUrl,
      location,
      condition,
      deposit,
      phone,
      paymentMethods
    } = req.body;

    if (
      !title?.trim() ||
      !category?.trim() ||
      !type ||
      price == null ||
      price === ""
    ) {
      return res.status(400).json({
        message: "Please complete the required product details."
      });
    }

    if (!["sale", "rent"].includes(type)) {
      return res.status(400).json({
        message: "Choose either thrift or rental."
      });
    }

    const numericPrice = Number(price);

    if (
      !Number.isFinite(numericPrice) ||
      numericPrice <= 0
    ) {
      return res.status(400).json({
        message: "Enter a valid price greater than zero."
      });
    }

    if (imageUrl) {
      const validImage =
        typeof imageUrl === "string" &&
        (
          /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(imageUrl) ||
          /^https?:\/\//i.test(imageUrl)
        );

      if (!validImage) {
        return res.status(400).json({
          message: "Please provide a valid product image."
        });
      }

      if (imageUrl.length > 7 * 1024 * 1024) {
        return res.status(413).json({
          message: "Product image is too large. Use an image under 5 MB."
        });
      }
    }

    const numericDeposit =
      deposit === "" || deposit == null
        ? 0
        : Number(deposit);

    if (
      type === "rent" &&
      (
        !Number.isFinite(numericDeposit) ||
        numericDeposit < 0
      )
    ) {
      return res.status(400).json({
        message: "Enter a valid rental security deposit."
      });
    }

   let sellerPhone = req.user.phone || "";

if (!sellerPhone) {
  sellerPhone = normalizeNepalPhone(phone);

  if (!sellerPhone) {
    return res.status(400).json({
      message: "Please add a valid Nepal phone number to your account."
    });
  }

  // Save the number to older accounts the first time they list.
  req.user.phone = sellerPhone;
}

    const acceptedMethods = normalizePaymentMethods(
      paymentMethods
    );

    if (!acceptedMethods.length) {
      return res.status(400).json({
        message: "Select at least one payment method."
      });
    }

    const item = {
      id: crypto.randomUUID(),
      title: title.trim(),
      category: category.trim(),
      type,
      price: numericPrice,
      size: size || "Not specified",
      description: description || "",
      imageUrl: imageUrl || "",
      location: location?.trim() || "Location not provided",
      condition: condition || "Good",
      deposit: type === "rent" ? numericDeposit : 0,

      phone: sellerPhone,
      paymentMethods: acceptedMethods,

      ownerId: req.user.id,
      ownerName: req.user.name,
      ownerEmail: req.user.email,

      createdAt: new Date().toISOString()
    };

    database.items.unshift(item);
    saveData();

    res.status(201).json({
  message: "Your item has been listed successfully.",
  item,
  user: publicUser(req.user)
});
  } catch (error) {
    console.error("Create listing error:", error);

    res.status(500).json({
      message: "Could not create your listing."
    });
  }
});

// ======================================================
// MY LISTINGS
// ======================================================

app.get("/api/my-items", authenticate, (req, res) => {
  const myItems = database.items.filter(
    item => String(item.ownerId) === String(req.user.id)
  );

  res.json(myItems);
});

// ======================================================
// DELETE LISTING
// ======================================================

app.delete("/api/items/:id", authenticate, (req, res) => {
  try {
    const itemId = String(req.params.id);

    const itemIndex = database.items.findIndex(
      item =>
        getItemId(item) === itemId &&
        String(item.ownerId) === String(req.user.id)
    );

    if (itemIndex === -1) {
      return res.status(404).json({
        message: "Item not found, or you are not its owner."
      });
    }

    const deletedItem = database.items[itemIndex];

    database.items.splice(itemIndex, 1);
    saveData();

    res.json({
      success: true,
      message: "Item deleted successfully.",
      itemId,
      title: deletedItem.title
    });
  } catch (error) {
    console.error("Delete error:", error);

    res.status(500).json({
      message: "Server error while deleting the item."
    });
  }
});

// ======================================================
// BUYER / SELLER MESSAGING
// ======================================================

function isConversationParticipant(conversation, userId) {
  return Boolean(
    conversation &&
    (
      String(conversation.buyerId) === String(userId) ||
      String(conversation.sellerId) === String(userId)
    )
  );
}

function conversationForUser(conversation, userId) {
  const otherName =
    String(conversation.buyerId) === String(userId)
      ? conversation.sellerName
      : conversation.buyerName;

  const unreadCount = database.messages.filter(
    message =>
      message.conversationId === conversation.id &&
      String(message.senderId) !== String(userId) &&
      !message.readAt
  ).length;

  return {
    ...conversation,
    otherName,
    unreadCount
  };
}

// START OR REOPEN CONVERSATION

app.post("/api/conversations", authenticate, (req, res) => {
  try {
    const itemId = String(req.body.itemId || "");

    const item = database.items.find(
      entry => getItemId(entry) === itemId
    );

    if (!item) {
      return res.status(404).json({
        message: "This listing could not be found."
      });
    }

    if (String(item.ownerId) === String(req.user.id)) {
      return res.status(400).json({
        message: "You cannot message yourself about your own listing."
      });
    }

    if (!item.ownerId) {
      return res.status(400).json({
        message: "This listing has no registered seller account."
      });
    }

    const seller = database.users.find(
      entry => String(entry.id) === String(item.ownerId)
    );

    const sellerName =
      seller?.name || item.ownerName || "CLOTH seller";

    let conversation = database.conversations.find(
      entry =>
        String(entry.itemId) === itemId &&
        String(entry.buyerId) === String(req.user.id) &&
        String(entry.sellerId) === String(item.ownerId)
    );

    if (!conversation) {
      const now = new Date().toISOString();

      conversation = {
        id: crypto.randomUUID(),
        itemId,
        itemTitle: item.title || "CLOTH listing",
        itemImage: item.imageUrl || item.image || "",
        itemPrice: item.price,
        itemType: item.type || "sale",
        buyerId: req.user.id,
        buyerName: req.user.name,
        sellerId: item.ownerId,
        sellerName,
        createdAt: now,
        updatedAt: now,
        lastMessage: "Conversation started",
        lastMessageAt: now
      };

      database.conversations.push(conversation);
      saveData();
    }

    res.status(200).json({
      conversation: conversationForUser(
        conversation,
        req.user.id
      )
    });
  } catch (error) {
    console.error("Start conversation error:", error);

    res.status(500).json({
      message: "Could not start this conversation."
    });
  }
});

// INBOX

app.get("/api/conversations", authenticate, (req, res) => {
  const conversations = database.conversations
    .filter(entry =>
      isConversationParticipant(entry, req.user.id)
    )
    .sort(
      (a, b) =>
        new Date(b.updatedAt || 0) -
        new Date(a.updatedAt || 0)
    )
    .map(entry =>
      conversationForUser(entry, req.user.id)
    );

  res.json(conversations);
});

// READ MESSAGES

app.get(
  "/api/conversations/:id/messages",
  authenticate,
  (req, res) => {
    const conversation = database.conversations.find(
      entry => entry.id === req.params.id
    );

    if (
      !isConversationParticipant(
        conversation,
        req.user.id
      )
    ) {
      return res.status(404).json({
        message: "Conversation not found."
      });
    }

    let changed = false;

    const messages = database.messages
      .filter(
        message =>
          message.conversationId === conversation.id
      )
      .sort(
        (a, b) =>
          new Date(a.createdAt) - new Date(b.createdAt)
      )
      .map(message => {
        if (
          String(message.senderId) !== String(req.user.id) &&
          !message.readAt
        ) {
          message.readAt = new Date().toISOString();
          changed = true;
        }

        return message;
      });

    if (changed) saveData();

    res.json(messages);
  }
);

// SEND MESSAGE

app.post(
  "/api/conversations/:id/messages",
  authenticate,
  (req, res) => {
    try {
      const conversation = database.conversations.find(
        entry => entry.id === req.params.id
      );

      if (
        !isConversationParticipant(
          conversation,
          req.user.id
        )
      ) {
        return res.status(404).json({
          message: "Conversation not found."
        });
      }

      const text = String(req.body.text || "").trim();

      if (!text) {
        return res.status(400).json({
          message: "Write a message before sending."
        });
      }

      if (text.length > 2000) {
        return res.status(400).json({
          message: "Messages must be 2,000 characters or fewer."
        });
      }

      const message = {
        id: crypto.randomUUID(),
        conversationId: conversation.id,
        senderId: req.user.id,
        senderName: req.user.name,
        text,
        createdAt: new Date().toISOString(),
        readAt: null
      };

      database.messages.push(message);

      conversation.lastMessage = text;
      conversation.lastMessageAt = message.createdAt;
      conversation.updatedAt = message.createdAt;

      saveData();

      res.status(201).json({ message });
    } catch (error) {
      console.error("Send message error:", error);

      res.status(500).json({
        message: "Could not send your message."
      });
    }
  }
);

// ======================================================
// ORDER HELPERS
// ======================================================

function createOrderRecord({
  item,
  buyer,
  paymentMethod,
  address,
  phone
}) {
  if (!PAYMENT_METHODS.includes(paymentMethod)) {
    throw new Error("Invalid payment method.");
  }

  const acceptedMethods = normalizePaymentMethods(
    item.paymentMethods
  );

  if (!acceptedMethods.includes(paymentMethod)) {
    throw new Error(
      "Seller does not accept this payment method."
    );
  }

  return {
    id: crypto.randomUUID(),

    itemId: getItemId(item),
    itemTitle: item.title,
    itemImage: item.imageUrl || item.image || "",

    sellerId: item.ownerId,
    sellerName: item.ownerName,
    sellerPhone: item.phone || "",

    buyerId: buyer.id,
    buyerName: buyer.name,
    buyerEmail: buyer.email,

    phone,
    address,

    paymentMethod,
    paymentStatus:
      paymentMethod === "cod"
        ? "Pending"
        : paymentMethod === "bank_transfer"
          ? "Awaiting manual verification"
          : "Awaiting gateway verification",

    orderStatus: "Pending",

    total: Number(item.price),

    gateway: null,
    gatewayTransactionId: null,
    gatewayBookingId: null,
    gatewayCorrelationId: null,
    khaltiPidx: null,

    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function updateOrder(order) {
  order.updatedAt = new Date().toISOString();
  saveData();
}

// ======================================================
// ESEWA PAYMENT INITIATION
// ======================================================

async function initiateEsewaPayment(order) {
  const secret = process.env.ESEWA_SECRET_KEY;

  if (!secret) {
    throw new Error(
      "ESEWA_SECRET_KEY is missing from your server .env file."
    );
  }

  const transactionUuid = order.id;
  const amount = Number(order.total).toFixed(2);

  const signature = signEsewa(
    [
      ["product_code", ESEWA_PRODUCT_CODE],
      ["amount", amount],
      ["transaction_uuid", transactionUuid]
    ],
    secret
  );

  const callbackUrl =
    `${API_PUBLIC_URL}/api/payments/esewa/callback`;

  const redirectUrl =
    `${API_PUBLIC_URL}/api/payments/esewa/return?orderId=${encodeURIComponent(order.id)}`;

  const payload = {
    product_code: ESEWA_PRODUCT_CODE,
    amount,
    transaction_uuid: transactionUuid,
    signed_field_names:
      "product_code,amount,transaction_uuid",
    signature,
    callback_url: callbackUrl,
    redirect_url: redirectUrl,
    properties: {
      customer_id: String(order.buyerId),
      remarks: `CLOTH.APP order ${order.id}`
    }
  };

  const data = await gatewayRequest(ESEWA_BOOK_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  if (
    !data.data?.booking_id ||
    !data.data?.deeplink ||
    !data.data?.correlation_id
  ) {
    throw new Error(
      data.error_message ||
      "eSewa did not return a valid payment link."
    );
  }

  order.gateway = "esewa";
  order.gatewayBookingId = data.data.booking_id;
  order.gatewayCorrelationId = data.data.correlation_id;
  order.paymentStatus = "Payment initiated";

  updateOrder(order);

  return {
    paymentUrl: data.data.deeplink,
    orderId: order.id,
    gateway: "esewa"
  };
}

// ======================================================
// ESEWA SERVER-SIDE STATUS VERIFICATION
// ======================================================

async function verifyEsewaOrder(order) {
  const secret = process.env.ESEWA_SECRET_KEY;

  if (!secret) {
    throw new Error("eSewa secret key is not configured.");
  }

  if (
    !order.gatewayBookingId ||
    !order.gatewayCorrelationId
  ) {
    throw new Error("eSewa payment reference is missing.");
  }

  const fields = [
    ["booking_id", order.gatewayBookingId],
    ["product_code", ESEWA_PRODUCT_CODE],
    ["correlation_id", order.gatewayCorrelationId]
  ];

  const signature = signEsewa(fields, secret);

  const payload = {
    booking_id: order.gatewayBookingId,
    product_code: ESEWA_PRODUCT_CODE,
    correlation_id: order.gatewayCorrelationId,
    signed_field_names:
      "booking_id,product_code,correlation_id",
    signature
  };

  const data = await gatewayRequest(ESEWA_STATUS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  const status = String(data.data?.status || "").toUpperCase();

  if (status === "SUCCESS") {
    order.paymentStatus = "Paid";
    order.orderStatus = "Confirmed";
    order.gatewayTransactionId =
      data.data.transaction_id || null;
  } else if (
    ["FAILED", "CANCELED", "REVERTED"].includes(status)
  ) {
    order.paymentStatus =
      status === "REVERTED" ? "Refunded" : "Failed";
  } else {
    order.paymentStatus = "Payment pending";
  }

  updateOrder(order);

  return {
    status,
    order
  };
}

// ======================================================
// ESEWA CALLBACK SIGNATURE VERIFICATION
// ======================================================

function verifyEsewaCallbackSignature(body) {
  const secret = process.env.ESEWA_SECRET_KEY;

  if (!secret || !body?.signed_field_names) {
    return false;
  }

  const fieldNames = String(
    body.signed_field_names
  ).split(",");

  const fields = [];

  for (const fieldName of fieldNames) {
    if (
      !Object.prototype.hasOwnProperty.call(
        body,
        fieldName
      )
    ) {
      return false;
    }

    fields.push([fieldName, body[fieldName]]);
  }

  const expected = signEsewa(fields, secret);

  return safeSignatureEqual(
    body.signature,
    expected
  );
}

// eSewa server callback

app.post(
  "/api/payments/esewa/callback",
  asyncHandler(async (req, res) => {
    const body = req.body;

    if (!verifyEsewaCallbackSignature(body)) {
      return res.status(400).json({
        message: "Invalid eSewa callback signature."
      });
    }

    const order = database.orders.find(
      entry =>
        entry.id === String(body.transaction_uuid || "") ||
        entry.gatewayCorrelationId ===
          String(body.correlation_id || "")
    );

    if (!order) {
      return res.status(404).json({
        message: "Order not found."
      });
    }

    if (
      body.product_code !== ESEWA_PRODUCT_CODE ||
      Number(body.amount) !== Number(order.total)
    ) {
      return res.status(400).json({
        message: "Payment details do not match this order."
      });
    }

    const result = await verifyEsewaOrder(order);

    res.json({
      message: "eSewa callback processed.",
      paymentStatus: result.order.paymentStatus
    });
  })
);

// Browser return from eSewa

app.get(
  "/api/payments/esewa/return",
  asyncHandler(async (req, res) => {
    const order = findOrder(req.query.orderId);

    if (!order || order.gateway !== "esewa") {
      return res.redirect(
        `${CLIENT_URL}/?payment=not-found`
      );
    }

    try {
      await verifyEsewaOrder(order);

      const result =
        order.paymentStatus === "Paid"
          ? "success"
          : "pending";

      return res.redirect(
        `${CLIENT_URL}/?payment=${result}&orderId=${encodeURIComponent(order.id)}`
      );
    } catch (error) {
      console.error("eSewa verification error:", error);

      return res.redirect(
        `${CLIENT_URL}/?payment=verification-error&orderId=${encodeURIComponent(order.id)}`
      );
    }
  })
);

// ======================================================
// KHALTI PAYMENT INITIATION
// ======================================================

async function initiateKhaltiPayment(order) {
  const secret = process.env.KHALTI_SECRET_KEY;

  if (!secret) {
    throw new Error(
      "KHALTI_SECRET_KEY is missing from your server .env file."
    );
  }

  const amountInPaisa = Math.round(
    Number(order.total) * 100
  );

  const payload = {
    return_url:
      `${API_PUBLIC_URL}/api/payments/khalti/callback`,

    website_url: CLIENT_URL,

    amount: amountInPaisa,

    purchase_order_id: order.id,

    purchase_order_name: order.itemTitle,

    customer_info: {
      name: order.buyerName,
      email: order.buyerEmail,
      phone: order.phone
    }
  };

  const data = await gatewayRequest(
    KHALTI_INITIATE_URL,
    {
      method: "POST",
      headers: {
        Authorization: `Key ${secret}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    }
  );

  if (!data.pidx || !data.payment_url) {
    throw new Error(
      data.detail ||
      "Khalti did not return a valid payment link."
    );
  }

  order.gateway = "khalti";
  order.khaltiPidx = data.pidx;
  order.paymentStatus = "Payment initiated";

  updateOrder(order);

  return {
    paymentUrl: data.payment_url,
    orderId: order.id,
    gateway: "khalti"
  };
}

// ======================================================
// KHALTI SERVER-SIDE LOOKUP
// ======================================================

async function verifyKhaltiOrder(order, pidx) {
  const secret = process.env.KHALTI_SECRET_KEY;

  if (!secret) {
    throw new Error("Khalti secret key is not configured.");
  }

  if (
    !order.khaltiPidx ||
    String(order.khaltiPidx) !== String(pidx)
  ) {
    throw new Error("Khalti payment reference does not match.");
  }

  const data = await gatewayRequest(
    KHALTI_LOOKUP_URL,
    {
      method: "POST",
      headers: {
        Authorization: `Key ${secret}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        pidx: order.khaltiPidx
      })
    }
  );

  const expectedAmount = Math.round(
    Number(order.total) * 100
  );

  if (
    Number(data.total_amount) !== expectedAmount
  ) {
    order.paymentStatus = "Amount mismatch";
    updateOrder(order);

    throw new Error(
      "Khalti payment amount does not match the order."
    );
  }

  if (data.status === "Completed") {
    if (data.refunded) {
      order.paymentStatus = "Refunded";
      order.orderStatus = "Pending";
    } else {
      order.paymentStatus = "Paid";
      order.orderStatus = "Confirmed";
      order.gatewayTransactionId =
        data.transaction_id || null;
    }
  } else if (
    ["User canceled", "Expired", "Failed"].includes(
      data.status
    )
  ) {
    order.paymentStatus = "Failed";
  } else if (data.status === "Refunded") {
    order.paymentStatus = "Refunded";
  } else {
    order.paymentStatus = "Payment pending";
  }

  updateOrder(order);

  return {
    status: data.status,
    order
  };
}

// ======================================================
// KHALTI CALLBACK
// ======================================================

app.get(
  "/api/payments/khalti/callback",
  asyncHandler(async (req, res) => {
    const pidx = String(req.query.pidx || "");

    if (!pidx) {
      return res.redirect(
        `${CLIENT_URL}/?payment=cancelled`
      );
    }

    const order = database.orders.find(
      entry =>
        entry.gateway === "khalti" &&
        String(entry.khaltiPidx) === pidx
    );

    if (!order) {
      return res.redirect(
        `${CLIENT_URL}/?payment=not-found`
      );
    }

    try {
      // Never trust the browser callback status alone.
      // Confirm payment using Khalti's server-side lookup.
      await verifyKhaltiOrder(order, pidx);

      const result =
        order.paymentStatus === "Paid"
          ? "success"
          : order.paymentStatus === "Failed"
            ? "failed"
            : "pending";

      return res.redirect(
        `${CLIENT_URL}/?payment=${result}&orderId=${encodeURIComponent(order.id)}`
      );
    } catch (error) {
      console.error("Khalti verification error:", error);

      return res.redirect(
        `${CLIENT_URL}/?payment=verification-error&orderId=${encodeURIComponent(order.id)}`
      );
    }
  })
);

// ======================================================
// CREATE ORDER
// ======================================================

app.post(
  "/api/orders",
  authenticate,
  asyncHandler(async (req, res) => {
    const {
      itemId,
      paymentMethod,
      address,
      phone
    } = req.body;

    if (
      !itemId ||
      !paymentMethod ||
      !address?.trim() ||
      !phone?.trim()
    ) {
      return res.status(400).json({
        message: "Please provide the item, payment method, phone and address."
      });
    }

    if (!validPhone(phone)) {
      return res.status(400).json({
        message: "Enter a valid phone number."
      });
    }

    if (!PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        message: "Choose a valid payment method."
      });
    }

    const item = database.items.find(
      entry => getItemId(entry) === String(itemId)
    );

    if (!item) {
      return res.status(404).json({
        message: "This product is no longer available."
      });
    }

    if (
      String(item.ownerId) === String(req.user.id)
    ) {
      return res.status(400).json({
        message: "You cannot order your own listing."
      });
    }

    const existingOrder = database.orders.find(
      order =>
        order.itemId === String(itemId) &&
        order.buyerId === req.user.id &&
        ["Payment initiated", "Payment pending", "Paid"].includes(
          order.paymentStatus
        )
    );

    if (existingOrder) {
      return res.status(409).json({
        message: "You already have an active order for this listing."
      });
    }

    let order;

    try {
      order = createOrderRecord({
        item,
        buyer: req.user,
        paymentMethod,
        address: address.trim(),
        phone: phone.trim()
      });
    } catch (error) {
      return res.status(400).json({
        message: error.message
      });
    }

    database.orders.unshift(order);
    saveData();

    // CASH ON DELIVERY
    if (paymentMethod === "cod") {
      return res.status(201).json({
        message: "Order placed successfully.",
        order
      });
    }

    // BANK TRANSFER / QR
    // This is a manual payment method, not an automated gateway.
    if (paymentMethod === "bank_transfer") {
      return res.status(201).json({
        message: "Order created. Awaiting manual payment verification.",
        order
      });
    }

    // ESEWA
    if (paymentMethod === "esewa") {
      try {
        const payment = await initiateEsewaPayment(order);

        return res.status(201).json({
          message: "eSewa payment initiated.",
          order,
          ...payment
        });
      } catch (error) {
        console.error("eSewa initiation error:", error);

        order.paymentStatus = "Payment initiation failed";
        updateOrder(order);

        return res.status(502).json({
          message: error.message ||
            "Could not initiate eSewa payment.",
          orderId: order.id
        });
      }
    }

    // KHALTI
    if (paymentMethod === "khalti") {
      try {
        const payment = await initiateKhaltiPayment(order);

        return res.status(201).json({
          message: "Khalti payment initiated.",
          order,
          ...payment
        });
      } catch (error) {
        console.error("Khalti initiation error:", error);

        order.paymentStatus = "Payment initiation failed";
        updateOrder(order);

        return res.status(502).json({
          message: error.message ||
            "Could not initiate Khalti payment.",
          orderId: order.id
        });
      }
    }
  })
);

// ======================================================
// MY ORDERS
// ======================================================

app.get("/api/my-orders", authenticate, (req, res) => {
  const orders = database.orders
    .filter(order =>
      getOrderForUser(order, req.user.id)
    )
    .sort(
      (a, b) =>
        new Date(b.createdAt || 0) -
        new Date(a.createdAt || 0)
    );

  res.json(orders);
});

// ======================================================
// CHECK AN ORDER'S PAYMENT STATUS
// ======================================================

app.get(
  "/api/orders/:id/payment-status",
  authenticate,
  asyncHandler(async (req, res) => {
    const order = findOrder(req.params.id);

    if (
      !order ||
      !getOrderForUser(order, req.user.id)
    ) {
      return res.status(404).json({
        message: "Order not found."
      });
    }

    try {
      if (
        order.gateway === "esewa" &&
        order.paymentStatus !== "Paid"
      ) {
        await verifyEsewaOrder(order);
      }

      if (
        order.gateway === "khalti" &&
        order.paymentStatus !== "Paid"
      ) {
        await verifyKhaltiOrder(
          order,
          order.khaltiPidx
        );
      }

      res.json({
        order
      });
    } catch (error) {
      console.error("Payment status check error:", error);

      res.status(502).json({
        message: error.message ||
          "Could not verify payment status.",
        order
      });
    }
  })
);

// ======================================================
// MANUAL BANK TRANSFER VERIFICATION
// ======================================================

// For portfolio/demo use only.
// Only the seller of the order can mark a bank transfer
// as manually verified. A real marketplace should use
// an admin verification workflow instead.

app.post(
  "/api/orders/:id/verify-bank-transfer",
  authenticate,
  (req, res) => {
    const order = findOrder(req.params.id);

    if (!order) {
      return res.status(404).json({
        message: "Order not found."
      });
    }

    if (
      String(order.sellerId) !== String(req.user.id)
    ) {
      return res.status(403).json({
        message: "Only the seller can verify this transfer."
      });
    }

    if (order.paymentMethod !== "bank_transfer") {
      return res.status(400).json({
        message: "This order is not a bank transfer order."
      });
    }

    if (order.paymentStatus === "Paid") {
      return res.json({
        message: "This order is already verified.",
        order
      });
    }

    order.paymentStatus = "Paid";
    order.orderStatus = "Confirmed";

    updateOrder(order);

    res.json({
      message: "Bank transfer marked as verified.",
      order
    });
  }
);

// ======================================================
// GLOBAL ERROR HANDLER
// ======================================================

app.use((error, req, res, next) => {
  console.error("Server error:", error);

  if (res.headersSent) {
    return next(error);
  }

  res.status(500).json({
    message: "An unexpected server error occurred."
  });
});

// ======================================================
// START SERVER
// ======================================================

app.listen(PORT, () => {
  console.log("----------------------------------");
  console.log("CLOTH.APP backend is running!");
  console.log(`API: http://localhost:${PORT}`);
  console.log(`Products: http://localhost:${PORT}/api/items`);
  console.log("Authentication: /api/auth");
  console.log("Messaging: /api/conversations");
  console.log("Orders: /api/orders");
  console.log("Payments: eSewa + Khalti sandbox");
  console.log("----------------------------------");
});
