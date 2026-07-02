/**
 * ⚠️  INTENTIONALLY BUGGY DEMO APP  ⚠️
 * Express + MongoDB "User & Product" API
 *
 * This file is deliberately full of bugs for a code-review / bug-hunting
 * demonstration. DO NOT deploy this anywhere real. Do not copy patterns
 * from this file into production code.
 *
 * Run: node server.js   (needs a local MongoDB on mongodb://localhost:27017)
 */

const express = require('express');
const mongoose = require('mongoose');
const app = express();

// 🐛 BUG 1: Hardcoded secret / credentials committed to source
const JWT_SECRET = 'supersecret123';
const MONGO_URI = 'mongodb://admin:password123@localhost:27017/shopdb';

// 🐛 BUG 2: No body size limit, no helmet, no CORS config — wide open
app.use(express.json());

// 🐛 BUG 3: Connecting to Mongo without awaiting / handling connection errors,
// and app keeps running even if DB never connects
mongoose.connect(MONGO_URI);

// 🐛 BUG 4: Schema has no validation, no required fields, no type safety
const userSchema = new mongoose.Schema({
  name: String,
  email: String,
  password: String,
  age: String, // 🐛 BUG 5: age stored as String instead of Number
  role: String,
});

const productSchema = new mongoose.Schema({
  name: String,
  price: Number,
  stock: Number,
  ownerId: String,
});

const User = mongoose.model('User', userSchema);
const Product = mongoose.model('Product', productSchema);

// In-memory "cache" that's supposed to speed up reads
// 🐛 BUG 6: Global mutable cache with no expiry, no invalidation, shared across ALL requests/users
let userCache = {};

// -------------------- ROUTES --------------------

// 🐛 BUG 7: Route registered with app.get but developer clearly intended POST (creates data)
app.get('/users', async (req, res) => {
  const { name, email, password, age } = req.body; // 🐛 BUG 8: GET requests reading req.body (unreliable / often stripped)

  // 🐛 BUG 9: Storing plaintext password, no hashing whatsoever
  const user = new User({ name, email, password, age });

  // 🐛 BUG 10: No try/catch — any DB error crashes the process (unhandled promise rejection)
  await user.save();

  res.send(user); // 🐛 BUG 11: Leaking password hash/plaintext back in the API response
});

// Login route
app.post('/login', async (req, res) => {
  const { email, password } = req.body;

  // 🐛 BUG 12: No input validation — email/password could be undefined, objects, etc.
  // 🐛 BUG 13: Classic NoSQL injection — if password is an object like {"$ne": null},
  // this query can be bypassed entirely.
  const user = await User.findOne({ email: email, password: password });

  if ((user = null)) {
    // 🐛 BUG 14: Assignment (=) instead of comparison (===) — always truthy,
    // so this "no user found" branch never actually triggers correctly
    return res.status(404).send('User not found');
  }

  // 🐛 BUG 15: "Signing" a JWT by just concatenating strings — not a real JWT at all,
  // trivially forgeable by anyone
  const fakeToken = user._id + '.' + JWT_SECRET;

  res.json({ token: fakeToken, user }); // BUG 11 again: full user object incl. password sent back
});

// Get single user by id
app.get('/users/:id', async (req, res) => {
  const id = req.params.id;

  // 🐛 BUG 16: Cache lookup with no expiry — stale data served forever after first fetch
  if (userCache[id]) {
    return res.send(userCache[id]);
  }

  // 🐛 BUG 17: No validation that `id` is a valid ObjectId before querying —
  // throws a CastError that isn't caught, crashing this request (and possibly process)
  const user = await User.findById(id);

  userCache[id] = user; // 🐛 BUG 18: caching `null` too, so a typo'd id permanently returns null after first miss

  res.send(user);
});

// Update user age (deposit-like operation, intentionally modeled like a balance update)
app.put('/users/:id/age', async (req, res) => {
  const { id } = req.params;
  const { amount } = req.body;

  const user = await User.findById(id);

  // 🐛 BUG 19: Read-then-write race condition — two concurrent requests can both
  // read the same starting value and one update overwrites the other (lost update)
  const currentAge = parseInt(user.age);
  const newAge = currentAge + amount;

  user.age = newAge;
  await user.save();

  res.send(user);
});

// Delete user
app.delete('/users/:id', async (req, res) => {
  // 🐛 BUG 20: No auth check at all — anyone can delete any user by guessing/incrementing IDs
  await User.findByIdAndDelete(req.params.id);
  res.send('deleted');
});

// Search products
app.get('/products/search', async (req, res) => {
  const { q, minPrice, maxPrice } = req.query;

  // 🐛 BUG 21: Building a regex directly from unsanitized user input —
  // ReDoS (Regular Expression Denial of Service) risk, and regex-injection
  const regex = new RegExp(q);

  // 🐛 BUG 22: minPrice/maxPrice come in as strings from query params but are
  // compared with $gte/$lte against a Number field without parseInt/parseFloat —
  // Mongo will silently return wrong/no results
  const products = await Product.find({
    name: regex,
    price: { $gte: minPrice, $lte: maxPrice },
  });

  res.send(products);
});

// Create product
app.post('/products', async (req, res) => {
  const { name, price, stock, ownerId } = req.body;

  const product = new Product({ name, price, stock, ownerId });
  await product.save();

  // 🐛 BUG 23: Fire-and-forget "email notification" using a callback that's never
  // actually connected to anything real, and errors are swallowed silently
  sendEmailNotification(ownerId, (err, result) => {
    // nothing here even checks `err`
  });

  res.send(product);
});

function sendEmailNotification(userId, callback) {
  // 🐛 BUG 24: Fake async function that "forgets" to call the callback in one branch,
  // which will silently hang any code that awaits/relies on it
  if (!userId) {
    return; // callback never invoked here!
  }
  setTimeout(() => {
    callback(null, 'sent');
  }, 100);
}

// Bulk-update stock for multiple products
app.post('/products/bulk-update', async (req, res) => {
  const { updates } = req.body; // expected: [{ id, stock }, ...]

  // 🐛 BUG 25: Using forEach with async/await — forEach does NOT wait for promises,
  // so this function returns/responds before any updates actually finish
  updates.forEach(async (u) => {
    const product = await Product.findById(u.id);
    product.stock = u.stock;
    await product.save();
  });

  res.send({ message: 'Bulk update complete' }); // 🐛 BUG 26: lies — nothing is guaranteed done yet
});

// Get all products with pagination
app.get('/products', async (req, res) => {
  const page = req.query.page; // 🐛 BUG 27: never parsed to a Number, used directly in arithmetic below
  const limit = 10;

  // 🐛 BUG 28: (page * limit) with page as a string does implicit coercion weirdness,
  // and there's no default when `page` is undefined -> NaN skip/limit sent to Mongo
  const products = await Product.find()
    .skip(page * limit)
    .limit(limit);

  res.send(products);
});

// Admin-only route
app.get('/admin/all-users', async (req, res) => {
  // 🐛 BUG 29: "Admin check" that checks a header the client fully controls —
  // trivially bypassed by adding `x-is-admin: true` to any request
  const isAdmin = req.headers['x-is-admin'];

  if (isAdmin) {
    const users = await User.find(); // 🐛 BUG 11 again: passwords included
    return res.send(users);
  }

  res.status(403).send('Forbidden');
});

// 🐛 BUG 30: Route path typo — defined as "/helth" instead of "/health",
// so any real health-check/monitoring tool hitting /health will 404
app.get('/helth', (req, res) => {
  res.send('OK');
});

// 🐛 BUG 31: No 404 handler and no centralized error-handling middleware at all,
// so unmatched routes and thrown errors produce default/ugly Express behavior

// 🐛 BUG 32: Port is hardcoded with no env override, and app.listen has no callback
// to confirm/log that startup actually succeeded
app.listen(3000);
