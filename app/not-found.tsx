import Link from "next/link";
export default function NotFound(){ return <section className="empty-state wrap not-found"><span>404</span><h1>That page took another path.</h1><p>It may have moved or no longer be available.</p><Link href="/" className="button-secondary">Explore the community feed</Link></section>; }
