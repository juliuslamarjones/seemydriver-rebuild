// /api/create-checkout-session.js
// Verifies Firebase ID token + verified email, then creates a $49/mo Fleet Stripe Checkout session.
import admin from 'firebase-admin';
import Stripe from 'stripe';

const DATABASE_URL = 'https://seemydriver-prod-default-rtdb.firebaseio.com';

function getAdmin() {
  if (!admin.apps.length) {
    const credential = process.env.FIREBASE_SERVICE_ACCOUNT
      ? admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
      : admin.credential.cert({
          projectId: 'seemydriver-prod',
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
          privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n')
        });
    admin.initializeApp({ credential, databaseURL: DATABASE_URL });
  }
  return admin;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const priceId = process.env.STRIPE_FLEET_PRICE_ID || process.env.STRIPE_PRO_PRICE_ID;
  if (!process.env.STRIPE_SECRET_KEY || !priceId) {
    return res.status(500).json({ error: 'Stripe billing is not configured on the server.' });
  }

  try {
    const fb = getAdmin();
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Sign in required for Fleet Command.' });
    }

    const decoded = await fb.auth().verifyIdToken(token);
    const uid = decoded.uid;
    const email = decoded.email || '';

    if (decoded.firebase?.sign_in_provider === 'anonymous' || !email || decoded.email_verified !== true) {
      return res.status(403).json({ error: 'A verified email address is required to subscribe to Fleet Command.' });
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const origin = req.headers.origin || 'https://www.seemydriver.com';

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      payment_method_types: ['card'],
      customer_email: email,
      client_reference_id: uid,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${origin}/fleet.html?checkout=success`,
      cancel_url: `${origin}/index.html?checkout=canceled`,
      metadata: {
        uid,
        email,
        plan: 'fleet_49'
      },
      subscription_data: {
        metadata: {
          uid,
          email,
          plan: 'fleet_49'
        }
      }
    });

    return res.status(200).json({ url: session.url });
  } catch (err) {
    console.error('Checkout session error:', err.message);
    return res.status(500).json({ error: err.message || 'Failed to create checkout session.' });
  }
}