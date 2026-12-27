// Google sign-in, live data and requests in Firestore. The rules let in only the owner's account;
// this configuration is public by design and gives no access by itself.
const VERSION = '13.5.1';
const base = `https://www.gstatic.com/firebasejs/${VERSION}`;
const [{ initializeApp }, auth, db] = await Promise.all([
  import(`${base}/firebase-app.js`), import(`${base}/firebase-auth.js`), import(`${base}/firebase-firestore.js`)]);

const app = initializeApp({
  apiKey: 'AIzaSyCSfwo1Ka1bkFITMAZ2d_UQP-TKJlUZzJU',
  authDomain: 'uspech-b88e8b.firebaseapp.com',
  projectId: 'uspech-b88e8b',
  appId: '1:544201502437:web:723c4caa7ef16e4a94ee0c',
});
const session = auth.getAuth(app);
const store = db.getFirestore(app);
const requests = db.collection(store, 'siete_requests');
const DONE_DAYS = 30;

const packed = at => ({ ...at, at: db.Timestamp.fromDate(at.at) });

export const backend = {
  onUser: callback => auth.onAuthStateChanged(session, callback),
  signIn: () => auth.signInWithPopup(session, new auth.GoogleAuthProvider()),
  signOut: () => auth.signOut(session),

  /** Calls `update(name, value)` with every change until the returned function is called. */
  watch(update, fail) {
    const stops = ['data', 'content', 'thumbs'].map(name =>
      db.onSnapshot(db.doc(store, 'siete', name), s => s.exists() && update(name, JSON.parse(s.data().json)), fail));
    stops.push(db.onSnapshot(db.doc(store, 'siete', 'worker'), s => update('seen', s.data()?.seen.toDate()), fail));
    const since = db.Timestamp.fromMillis(Date.now() - DONE_DAYS * 86400000);
    stops.push(db.onSnapshot(db.query(requests, db.where('at', '>=', since)), s =>
      update('requests', s.docs.map(d => ({ id: d.id, ...d.data(), at: d.data().at.toDate() }))), fail));
    return () => stops.forEach(stop => stop());
  },

  /** Saves all requests together, or none of them. */
  add(list) {
    const batch = db.writeBatch(store);
    for (const item of list) {
      batch.set(db.doc(requests), packed({ action: 'publish', title: '', text: '', url: '', ...item,
        status: 'waiting', createdAt: db.serverTimestamp() }));
    }
    return batch.commit();
  },
  change: (id, fields) => db.updateDoc(db.doc(requests, id), fields.at ? packed(fields) : fields),
  remove: id => db.deleteDoc(db.doc(requests, id)),
};
