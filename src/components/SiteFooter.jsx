import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/Authcontext";
import "../styles/SiteFooter.css";

const FAQ_ITEMS = [
  {
    question: "How do I place an order?",
    answer:
      "Browse the menu, add items to your cart, and complete checkout. Sign in if prompted, then follow order updates in My Orders.",
  },
  {
    question: "Can I choose Pickup or Delivery?",
    answer:
      "Yes. Choose Pickup (Takeout) or Delivery at checkout, then follow live order-status updates in My Orders. Delivery availability depends on your area.",
  },
  {
    question: "Which payment methods can I use?",
    answer:
      "Choose GCash/QR or the cash option shown at checkout. Cash on Delivery or Cash upon Pickup is available when offered for your order.",
  },
  {
    question: "How does Order QR verification work?",
    answer:
      "Open your order QR in My Orders and show it to the rider at Delivery hand-off or to café staff at Pickup. They scan it to verify the order and confirm hand-off.",
  },
  {
    question: "Why is my GCash/QR receipt Pending review?",
    answer:
      "Uploaded receipts may show Pending review briefly while café staff checks the payment reference and screenshot. The payment is marked confirmed after verification.",
  },
  {
    question: "What is the reservation fee and how is the advance used?",
    answer:
      "Reservations cost ₱50.00 per guest. Choose half upfront by GCash/Maya (₱125.00 for five guests) or pay the full fee. Once staff verifies payment, the advance is credited against your in-café food and drink bill. For a ₱125.00 advance, pay the difference if your bill exceeds it; if your bill is lower, staff returns the unused amount.",
  },
  {
    question: "Can I leave a rating or review?",
    answer:
      "Yes. After an order is marked Completed, visit My Reviews to leave a rating and feedback. You can submit one review for each completed order.",
  },
];

function FooterLinkGroup({
  id,
  title,
  isMobile,
  expandedGroup,
  onToggle,
  children,
}) {
  const isExpanded = !isMobile || expandedGroup === id;
  const panelId = `footer-${id}-links`;

  return (
    <section
      className={`footer-link-group${isMobile && isExpanded ? " is-expanded" : ""}`}
      aria-label={`${title} links`}
    >
      <h2 className="footer-link-group-heading">{title}</h2>
      <button
        type="button"
        className="footer-group-toggle"
        aria-expanded={isExpanded}
        aria-controls={panelId}
        onClick={() => onToggle(id)}
      >
        <span>{title}</span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div
        id={panelId}
        className="footer-link-panel"
        aria-hidden={!isExpanded}
        inert={isMobile && !isExpanded}
      >
        <div className="footer-link-panel-inner">{children}</div>
      </div>
    </section>
  );
}

function SiteFooter() {
  const { user } = useAuth();
  const homePath = user ? "/customer" : "/";
  const [isMobile, setIsMobile] = useState(
    () => window.matchMedia("(max-width: 767px)").matches
  );
  const [expandedGroup, setExpandedGroup] = useState(null);
  const [isFaqOpen, setIsFaqOpen] = useState(false);
  const faqDialogRef = useRef(null);

  useEffect(() => {
    const mobileQuery = window.matchMedia("(max-width: 767px)");
    const updateMobileState = () => setIsMobile(mobileQuery.matches);

    updateMobileState();
    mobileQuery.addEventListener("change", updateMobileState);

    return () =>
      mobileQuery.removeEventListener("change", updateMobileState);
  }, []);

  useEffect(() => {
    const dialog = faqDialogRef.current;
    if (!dialog) return;

    if (isFaqOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isFaqOpen && dialog.open) {
      dialog.close();
    }
  }, [isFaqOpen]);

  const toggleGroup = (groupId) => {
    setExpandedGroup((currentGroup) =>
      currentGroup === groupId ? null : groupId
    );
  };

  return (
    <footer className="home-footer">
      <div className="footer-inner">
        <div className="footer-branding">
          <Link
            to={homePath}
            className="footer-brand"
            aria-label="Cactus Café home"
          >
            <span className="footer-monogram" aria-hidden="true">
              C
            </span>
            <span>Cactus Café</span>
          </Link>
          <p className="footer-note">Freshly made, thoughtfully shared.</p>
        </div>

        <nav className="footer-navigation" aria-label="Footer navigation">
          <FooterLinkGroup
            id="shop"
            title="Shop"
            isMobile={isMobile}
            expandedGroup={expandedGroup}
            onToggle={toggleGroup}
          >
            <ul>
              <li>
                <Link to="/menu">All Products</Link>
              </li>
              <li>
                <Link to="/menu?filter=best-sellers">
                  Best Sellers
                </Link>
              </li>
            </ul>
          </FooterLinkGroup>

          <FooterLinkGroup
            id="help"
            title="Help"
            isMobile={isMobile}
            expandedGroup={expandedGroup}
            onToggle={toggleGroup}
          >
            <ul>
              <li>
                <Link to="/my-orders">Track Order</Link>
              </li>
              <li>
                <button
                  type="button"
                  className="footer-faq-trigger"
                  onClick={() => setIsFaqOpen(true)}
                >
                  FAQs
                </button>
              </li>
            </ul>
          </FooterLinkGroup>

          <FooterLinkGroup
            id="about"
            title="About"
            isMobile={isMobile}
            expandedGroup={expandedGroup}
            onToggle={toggleGroup}
          >
            <ul>
              <li>
                <Link to="/about">Our Story</Link>
              </li>
            </ul>
          </FooterLinkGroup>
        </nav>

        <div className="footer-bottom">
          <nav className="footer-legal" aria-label="Legal information">
            <Link to="/terms">Terms &amp; Conditions</Link>
            <Link to="/privacy">Privacy Policy</Link>
          </nav>
          <p className="footer-copyright">
            © {new Date().getFullYear()} Cactus Café. All rights reserved.
          </p>
        </div>
      </div>
      <dialog
        ref={faqDialogRef}
        className="footer-faq-dialog"
        aria-labelledby="footer-faq-title"
        onClose={() => setIsFaqOpen(false)}
      >
        <div className="footer-faq-content">
          <header className="footer-faq-header">
            <div>
              <p className="footer-faq-eyebrow">CACTUS CAFÉ HELP</p>
              <h2 id="footer-faq-title">Frequently asked questions</h2>
            </div>
            <button
              type="button"
              className="footer-faq-close"
              aria-label="Close frequently asked questions"
              onClick={() => faqDialogRef.current?.close()}
            >
              ×
            </button>
          </header>
          <div className="footer-faq-answers">
            {FAQ_ITEMS.map(({ question, answer }) => (
              <section key={question}>
                <h3>{question}</h3>
                <p>{answer}</p>
              </section>
            ))}
          </div>
        </div>
      </dialog>
    </footer>
  );
}

export default SiteFooter;
