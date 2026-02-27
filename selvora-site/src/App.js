import { useState, useEffect, useRef } from "react";

const useInView = (threshold = 0.15) => {
  const ref = useRef(null);
  const [isVisible, setIsVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) setIsVisible(true); },
      { threshold }
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [threshold]);
  return [ref, isVisible];
};

const FadeIn = ({ children, delay = 0, className = "" }) => {
  const [ref, isVisible] = useInView();
  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: isVisible ? 1 : 0,
        transform: isVisible ? "translateY(0)" : "translateY(28px)",
        transition: `all 0.7s cubic-bezier(0.22, 1, 0.36, 1) ${delay}s`,
      }}
    >
      {children}
    </div>
  );
};

const Counter = ({ end, suffix = "", duration = 2000 }) => {
  const [count, setCount] = useState(0);
  const [ref, isVisible] = useInView();
  useEffect(() => {
    if (!isVisible) return;
    let start = 0;
    const step = end / (duration / 16);
    const timer = setInterval(() => {
      start += step;
      if (start >= end) { setCount(end); clearInterval(timer); }
      else setCount(Math.floor(start));
    }, 16);
    return () => clearInterval(timer);
  }, [isVisible, end, duration]);
  return <span ref={ref}>{count}{suffix}</span>;
};

// ─── NAV ───
const Nav = () => {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <nav style={{
      position: "fixed", top: 0, width: "100%", zIndex: 1000,
      padding: scrolled ? "0.8rem 6%" : "1.2rem 6%",
      background: scrolled ? "rgba(7,11,20,0.92)" : "transparent",
      backdropFilter: scrolled ? "blur(24px)" : "none",
      borderBottom: scrolled ? "1px solid rgba(255,255,255,0.04)" : "none",
      transition: "all 0.4s ease",
      display: "flex", justifyContent: "space-between", alignItems: "center",
    }}>
      <a href="#" style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none" }}>
        <div style={{
          width: 34, height: 34, background: "linear-gradient(135deg, #3B82F6, #1D4ED8)",
          display: "flex", alignItems: "center", justifyContent: "center",
          fontWeight: 700, fontSize: "0.95rem", color: "#fff",
          borderRadius: 8, letterSpacing: "-0.02em",
        }}>S</div>
        <span style={{
          fontSize: "1.25rem", color: "#fff", fontWeight: 600,
          letterSpacing: "-0.03em",
        }}>Selvora</span>
      </a>
      <div style={{ display: "flex", alignItems: "center", gap: "2rem" }}>
        {["Services", "About", "Team", "Contact"].map(item => (
          <a key={item} href={`#${item.toLowerCase()}`} style={{
            color: "rgba(255,255,255,0.55)", textDecoration: "none",
            fontSize: "0.82rem", fontWeight: 500, letterSpacing: "0.04em",
            textTransform: "uppercase", transition: "color 0.3s",
          }}
          onMouseEnter={e => e.target.style.color = "#fff"}
          onMouseLeave={e => e.target.style.color = "rgba(255,255,255,0.55)"}
          >{item}</a>
        ))}
        <a href="#contact" style={{
          background: "#fff", color: "#070B14", padding: "0.5rem 1.3rem",
          borderRadius: 6, fontSize: "0.82rem", fontWeight: 600,
          textDecoration: "none", letterSpacing: "0.02em",
          transition: "all 0.3s",
        }}
        onMouseEnter={e => { e.target.style.background = "#3B82F6"; e.target.style.color = "#fff"; }}
        onMouseLeave={e => { e.target.style.background = "#fff"; e.target.style.color = "#070B14"; }}
        >Get in Touch</a>
      </div>
    </nav>
  );
};

// ─── HERO ───
const Hero = () => (
  <section style={{
    minHeight: "100vh", display: "flex", flexDirection: "column",
    justifyContent: "center", padding: "8rem 6% 4rem",
    position: "relative", overflow: "hidden",
  }}>
    {/* Background glow */}
    <div style={{
      position: "absolute", top: "-20%", right: "-10%",
      width: 800, height: 800,
      background: "radial-gradient(circle, rgba(59,130,246,0.07) 0%, transparent 65%)",
      pointerEvents: "none",
    }} />
    <div style={{
      position: "absolute", bottom: "-30%", left: "-15%",
      width: 600, height: 600,
      background: "radial-gradient(circle, rgba(59,130,246,0.04) 0%, transparent 65%)",
      pointerEvents: "none",
    }} />

    <FadeIn>
      <div style={{
        display: "inline-flex", alignItems: "center", gap: 8,
        border: "1px solid rgba(59,130,246,0.2)", borderRadius: 50,
        padding: "6px 16px", marginBottom: 32, width: "fit-content",
        background: "rgba(59,130,246,0.06)",
      }}>
        <div style={{
          width: 6, height: 6, borderRadius: "50%", background: "#3B82F6",
          animation: "pulse 2s infinite",
        }} />
        <span style={{ fontSize: "0.78rem", color: "rgba(59,130,246,0.9)", fontWeight: 500, letterSpacing: "0.03em" }}>
          Oracle Cloud Implementation Partner — KSA & GCC
        </span>
      </div>
    </FadeIn>

    <FadeIn delay={0.1}>
      <h1 style={{
        fontSize: "clamp(2.6rem, 5.5vw, 4.8rem)", fontWeight: 600,
        lineHeight: 1.08, maxWidth: 750, letterSpacing: "-0.035em",
        color: "#fff",
      }}>
        Oracle expertise.{" "}
        <span style={{
          background: "linear-gradient(135deg, #60A5FA, #3B82F6)",
          WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
        }}>Remote delivery.</span>
      </h1>
    </FadeIn>

    <FadeIn delay={0.2}>
      <p style={{
        fontSize: "1.1rem", color: "rgba(255,255,255,0.45)",
        maxWidth: 520, lineHeight: 1.75, marginTop: 24,
        fontWeight: 400, letterSpacing: "0.01em",
      }}>
        We implement, optimize, and support Oracle Fusion Cloud & EBS for
        organizations across Saudi Arabia and the Gulf — from configuration
        to custom development.
      </p>
    </FadeIn>

    <FadeIn delay={0.3}>
      <div style={{ display: "flex", gap: 12, marginTop: 36, flexWrap: "wrap" }}>
        <a href="#contact" style={{
          background: "#fff", color: "#070B14", padding: "14px 28px",
          borderRadius: 8, fontSize: "0.92rem", fontWeight: 600,
          textDecoration: "none", transition: "all 0.3s",
          display: "inline-flex", alignItems: "center", gap: 8,
        }}
        onMouseEnter={e => { e.target.style.background = "#3B82F6"; e.target.style.color = "#fff"; }}
        onMouseLeave={e => { e.target.style.background = "#fff"; e.target.style.color = "#070B14"; }}
        >
          Start a Conversation
          <span style={{ fontSize: "1.1rem" }}>→</span>
        </a>
        <a href="#services" style={{
          background: "transparent", color: "rgba(255,255,255,0.6)",
          padding: "14px 28px", borderRadius: 8, fontSize: "0.92rem",
          fontWeight: 500, textDecoration: "none",
          border: "1px solid rgba(255,255,255,0.1)", transition: "all 0.3s",
        }}
        onMouseEnter={e => { e.target.style.borderColor = "rgba(59,130,246,0.5)"; e.target.style.color = "#fff"; }}
        onMouseLeave={e => { e.target.style.borderColor = "rgba(255,255,255,0.1)"; e.target.style.color = "rgba(255,255,255,0.6)"; }}
        >View Services</a>
      </div>
    </FadeIn>

    <FadeIn delay={0.45}>
      <div style={{
        display: "flex", gap: "3.5rem", marginTop: 72,
        paddingTop: 40, borderTop: "1px solid rgba(255,255,255,0.06)",
        flexWrap: "wrap",
      }}>
        {[
          { num: 10, suffix: "+", label: "ERP Implementations" },
          { num: 3, suffix: "", label: "Countries Delivered" },
          { num: 10, suffix: "+", label: "Oracle Certifications" },
          { num: 5, suffix: "+", label: "Consultants" },
        ].map((s, i) => (
          <div key={i}>
            <div style={{ fontSize: "2.2rem", fontWeight: 600, color: "#fff", letterSpacing: "-0.03em" }}>
              <Counter end={s.num} />{s.suffix}
            </div>
            <div style={{
              fontSize: "0.72rem", color: "rgba(255,255,255,0.3)",
              textTransform: "uppercase", letterSpacing: "0.08em",
              marginTop: 4, fontWeight: 500,
            }}>{s.label}</div>
          </div>
        ))}
      </div>
    </FadeIn>
  </section>
);

// ─── SERVICES ───
const services = [
  { icon: "⚙️", title: "Fusion Cloud SCM", desc: "Procurement, Inventory Management, and Order Management — configuration, testing, and go-live support." },
  { icon: "📊", title: "Fusion Cloud Financials", desc: "GL, AP, AR, Fixed Assets, Cash Management, Intercompany, and Subledger Accounting configuration." },
  { icon: "🏭", title: "Discrete Manufacturing", desc: "Production planning, work orders, and shop floor execution for textile, garment, and retail industries." },
  { icon: "🇸🇦", title: "KSA ZATCA Compliance", desc: "E-Invoicing Phase 2, reverse charge VAT, tax reporting, and ZATCA integration on Oracle Fusion." },
  { icon: "📁", title: "FBDI Data Migration", desc: "Data extraction, template preparation, and loading via File-Based Data Import. Clean migrations, on schedule." },
  { icon: "📄", title: "BIP Reports & OTBI", desc: "Custom BI Publisher reports, OTBI analytics, and Financial Reporting Studio dashboards." },
  { icon: "💻", title: "Oracle APEX Development", desc: "Custom apps, workflow automation, REST API integrations, and AI-powered solutions on APEX." },
  { icon: "🔗", title: "OIC Integrations", desc: "Oracle Integration Cloud orchestrations connecting Fusion with banks, government portals, and legacy systems." },
  { icon: "🛡️", title: "Post Go-Live Support", desc: "Production support, issue resolution, quarterly update analysis, and optimization after your partner exits." },
];

const Services = () => (
  <section id="services" style={{ padding: "7rem 6%", position: "relative" }}>
    <div style={{
      position: "absolute", top: 0, left: 0, right: 0,
      height: 1, background: "linear-gradient(90deg, transparent, rgba(59,130,246,0.15), transparent)",
    }} />
    <FadeIn>
      <span style={{
        fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.15em",
        color: "#3B82F6", fontWeight: 600,
      }}>What We Deliver</span>
    </FadeIn>
    <FadeIn delay={0.1}>
      <h2 style={{
        fontSize: "clamp(1.8rem, 3.5vw, 2.8rem)", fontWeight: 600,
        letterSpacing: "-0.03em", marginTop: 12, marginBottom: 48,
        maxWidth: 550, lineHeight: 1.15,
      }}>
        End-to-end Oracle Cloud services
      </h2>
    </FadeIn>
    <div style={{
      display: "grid",
      gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
      gap: 16,
    }}>
      {services.map((s, i) => (
        <FadeIn key={i} delay={0.05 * i}>
          <ServiceCard {...s} />
        </FadeIn>
      ))}
    </div>
  </section>
);

const ServiceCard = ({ icon, title, desc }) => {
  const [hovered, setHovered] = useState(false);
  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        padding: "28px 28px 32px", borderRadius: 12,
        background: hovered ? "rgba(59,130,246,0.04)" : "rgba(255,255,255,0.02)",
        border: `1px solid ${hovered ? "rgba(59,130,246,0.15)" : "rgba(255,255,255,0.04)"}`,
        transition: "all 0.4s ease",
        transform: hovered ? "translateY(-2px)" : "none",
        cursor: "default", height: "100%",
      }}
    >
      <span style={{ fontSize: "1.4rem", display: "block", marginBottom: 16 }}>{icon}</span>
      <h3 style={{
        fontSize: "1rem", fontWeight: 600, marginBottom: 8,
        letterSpacing: "-0.01em", color: "#fff",
      }}>{title}</h3>
      <p style={{
        fontSize: "0.85rem", color: "rgba(255,255,255,0.38)",
        lineHeight: 1.7, fontWeight: 400,
      }}>{desc}</p>
    </div>
  );
};

// ─── ABOUT / WHY US ───
const About = () => (
  <section id="about" style={{
    padding: "7rem 6%", position: "relative",
  }}>
    <div style={{
      position: "absolute", top: 0, left: 0, right: 0,
      height: 1, background: "linear-gradient(90deg, transparent, rgba(59,130,246,0.15), transparent)",
    }} />
    <FadeIn>
      <span style={{
        fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.15em",
        color: "#3B82F6", fontWeight: 600,
      }}>Why Selvora</span>
    </FadeIn>
    <FadeIn delay={0.1}>
      <h2 style={{
        fontSize: "clamp(1.8rem, 3.5vw, 2.8rem)", fontWeight: 600,
        letterSpacing: "-0.03em", marginTop: 12, marginBottom: 48,
        maxWidth: 600, lineHeight: 1.15,
      }}>
        Not your typical offshore team
      </h2>
    </FadeIn>

    <div style={{
      display: "grid", gridTemplateColumns: "1fr 1fr",
      gap: "4rem", alignItems: "start",
    }}>
      <FadeIn delay={0.15}>
        <div>
          <p style={{
            fontSize: "1.05rem", color: "rgba(255,255,255,0.42)",
            lineHeight: 1.85, marginBottom: 20,
          }}>
            Most offshore Oracle teams give you warm bodies who follow instructions. We give you consultants who understand the business logic behind the configuration.
          </p>
          <p style={{
            fontSize: "1.05rem", color: "rgba(255,255,255,0.42)",
            lineHeight: 1.85, marginBottom: 20,
          }}>
            Our team includes ACCA-qualified accountants who know <em style={{ color: "rgba(255,255,255,0.65)", fontStyle: "normal" }}>why</em> a subledger accounting rule matters — not just how to set one up.
          </p>
          <p style={{
            fontSize: "0.92rem", color: "rgba(59,130,246,0.7)",
            lineHeight: 1.8, paddingLeft: 20,
            borderLeft: "2px solid rgba(59,130,246,0.25)",
            marginTop: 28,
          }}>
            When your supplier reconciliation breaks because Oracle handles reverse charge VAT differently at prepayment application — we don't just raise an SR. We trace it from SLA journal line rules to the GL impact and tell you exactly what's happening.
          </p>
        </div>
      </FadeIn>

      <FadeIn delay={0.25}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {[
            { icon: "◆", title: "PwC-Trained Consultants", desc: "Our team comes from PwC's advisory practice with implementation methodology discipline." },
            { icon: "◆", title: "Multi-Country Delivery", desc: "Implementations across Pakistan, Bangladesh, Sri Lanka, and Saudi Arabia." },
            { icon: "◆", title: "60–70% Cost Advantage", desc: "Senior Oracle Cloud expertise at offshore rates. Same timezone as KSA." },
            { icon: "◆", title: "Accounting + Technical", desc: "ACCA-qualified team bridging financial logic and ERP configuration." },
          ].map((p, i) => (
            <div key={i} style={{
              display: "flex", gap: 16, alignItems: "flex-start",
              padding: "20px 24px", borderRadius: 10,
              background: "rgba(255,255,255,0.02)",
              border: "1px solid rgba(255,255,255,0.04)",
            }}>
              <span style={{
                color: "#3B82F6", fontSize: "0.65rem", marginTop: 5,
                flexShrink: 0,
              }}>{p.icon}</span>
              <div>
                <h4 style={{
                  fontSize: "0.9rem", fontWeight: 600, color: "#fff",
                  marginBottom: 4, letterSpacing: "-0.01em",
                }}>{p.title}</h4>
                <p style={{
                  fontSize: "0.82rem", color: "rgba(255,255,255,0.35)",
                  lineHeight: 1.65,
                }}>{p.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </FadeIn>
    </div>
  </section>
);

// ─── CERTIFICATIONS ───
const certs = [
  "Oracle Order Management Implementation Professional",
  "Oracle Fusion Cloud ERP Essentials",
  "Oracle Fusion SCM Process Essentials",
  "OCI Foundations Associate",
  "Oracle APEX Developer",
  "Oracle AI Agent Studio Foundations",
  "Oracle Inventory Management Implementation",
  "ACCA — Chartered Certified Accountants",
  "BSc Applied Accounting — Oxford Brookes",
];

const Certifications = () => (
  <section style={{ padding: "5rem 6%", position: "relative" }}>
    <div style={{
      position: "absolute", top: 0, left: 0, right: 0,
      height: 1, background: "linear-gradient(90deg, transparent, rgba(59,130,246,0.15), transparent)",
    }} />
    <FadeIn>
      <div style={{ textAlign: "center" }}>
        <span style={{
          fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.15em",
          color: "#3B82F6", fontWeight: 600,
        }}>Credentials</span>
        <h2 style={{
          fontSize: "clamp(1.6rem, 3vw, 2.4rem)", fontWeight: 600,
          letterSpacing: "-0.03em", marginTop: 12, marginBottom: 36,
        }}>Oracle Certified. ACCA Qualified.</h2>
      </div>
    </FadeIn>
    <FadeIn delay={0.15}>
      <div style={{
        display: "flex", flexWrap: "wrap", justifyContent: "center",
        gap: 10, maxWidth: 900, margin: "0 auto",
      }}>
        {certs.map((c, i) => (
          <span key={i} style={{
            padding: "8px 18px", borderRadius: 50,
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.06)",
            fontSize: "0.78rem", color: "rgba(255,255,255,0.5)",
            fontWeight: 500, display: "flex", alignItems: "center", gap: 6,
            transition: "all 0.3s",
          }}>
            <span style={{ color: "#3B82F6", fontSize: "0.7rem" }}>✓</span>
            {c}
          </span>
        ))}
      </div>
    </FadeIn>
  </section>
);

// ─── TEAM ───
const Team = () => (
  <section id="team" style={{ padding: "7rem 6%", position: "relative" }}>
    <div style={{
      position: "absolute", top: 0, left: 0, right: 0,
      height: 1, background: "linear-gradient(90deg, transparent, rgba(59,130,246,0.15), transparent)",
    }} />
    <FadeIn>
      <span style={{
        fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.15em",
        color: "#3B82F6", fontWeight: 600,
      }}>Our Team</span>
    </FadeIn>
    <FadeIn delay={0.1}>
      <h2 style={{
        fontSize: "clamp(1.8rem, 3.5vw, 2.8rem)", fontWeight: 600,
        letterSpacing: "-0.03em", marginTop: 12, marginBottom: 16,
        maxWidth: 500,
      }}>Small team. Deep expertise.</h2>
    </FadeIn>
    <FadeIn delay={0.15}>
      <p style={{
        color: "rgba(255,255,255,0.4)", maxWidth: 550, lineHeight: 1.75,
        fontSize: "1rem", marginBottom: 40,
      }}>
        A focused team of Oracle certified consultants with collective experience across
        10+ full-cycle ERP implementations. Functional, financial, and technical — under one roof.
      </p>
    </FadeIn>

    <div style={{
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
      gap: 16,
    }}>
      {[
        { num: 5, suffix: "+", label: "Oracle Consultants" },
        { num: 4, suffix: "+", label: "Avg. Years Experience" },
        { num: 10, suffix: "+", label: "Oracle Certifications" },
        { num: 6, suffix: "+", label: "Full-Cycle Implementations" },
      ].map((s, i) => (
        <FadeIn key={i} delay={0.1 + i * 0.08}>
          <div style={{
            padding: "32px 24px", borderRadius: 12, textAlign: "center",
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.04)",
          }}>
            <div style={{
              fontSize: "2.4rem", fontWeight: 600, letterSpacing: "-0.03em",
              background: "linear-gradient(135deg, #60A5FA, #3B82F6)",
              WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
            }}>
              <Counter end={s.num} />{s.suffix}
            </div>
            <div style={{
              fontSize: "0.72rem", color: "rgba(255,255,255,0.3)",
              textTransform: "uppercase", letterSpacing: "0.07em",
              marginTop: 6, fontWeight: 500,
            }}>{s.label}</div>
          </div>
        </FadeIn>
      ))}
    </div>
  </section>
);

// ─── CONTACT ───
const Contact = () => {
  const [hoveredBtn, setHoveredBtn] = useState(null);
  return (
    <section id="contact" style={{
      padding: "7rem 6%", textAlign: "center", position: "relative",
      overflow: "hidden",
    }}>
      <div style={{
        position: "absolute", top: 0, left: 0, right: 0,
        height: 1, background: "linear-gradient(90deg, transparent, rgba(59,130,246,0.15), transparent)",
      }} />
      <div style={{
        position: "absolute", top: "50%", left: "50%",
        transform: "translate(-50%, -50%)",
        width: 600, height: 600,
        background: "radial-gradient(circle, rgba(59,130,246,0.05) 0%, transparent 65%)",
        pointerEvents: "none",
      }} />

      <FadeIn>
        <span style={{
          fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.15em",
          color: "#3B82F6", fontWeight: 600,
        }}>Get Started</span>
      </FadeIn>
      <FadeIn delay={0.1}>
        <h2 style={{
          fontSize: "clamp(1.8rem, 3.5vw, 2.8rem)", fontWeight: 600,
          letterSpacing: "-0.03em", marginTop: 16, position: "relative",
        }}>
          Ready to talk about your<br />Oracle Cloud project?
        </h2>
      </FadeIn>
      <FadeIn delay={0.2}>
        <p style={{
          color: "rgba(255,255,255,0.4)", marginTop: 16,
          fontSize: "1.02rem", maxWidth: 480, marginLeft: "auto",
          marginRight: "auto", lineHeight: 1.75, position: "relative",
        }}>
          Whether you need full implementation support, extra hands during UAT,
          or ongoing production support — we're ready to deliver.
        </p>
      </FadeIn>
      <FadeIn delay={0.3}>
        <div style={{
          display: "flex", justifyContent: "center", gap: 12,
          marginTop: 36, position: "relative", flexWrap: "wrap",
        }}>
          <a href="mailto:faizan@selvoraconsulting.com"
            onMouseEnter={() => setHoveredBtn("email")}
            onMouseLeave={() => setHoveredBtn(null)}
            style={{
              background: hoveredBtn === "email" ? "#3B82F6" : "#fff",
              color: hoveredBtn === "email" ? "#fff" : "#070B14",
              padding: "14px 32px", borderRadius: 8, fontSize: "0.92rem",
              fontWeight: 600, textDecoration: "none", transition: "all 0.3s",
              display: "inline-flex", alignItems: "center", gap: 8,
            }}>
            Email Us <span>→</span>
          </a>
          <a href="https://wa.me/923265722848" target="_blank"
            onMouseEnter={() => setHoveredBtn("wa")}
            onMouseLeave={() => setHoveredBtn(null)}
            style={{
              background: "transparent",
              color: hoveredBtn === "wa" ? "#fff" : "rgba(255,255,255,0.6)",
              padding: "14px 32px", borderRadius: 8, fontSize: "0.92rem",
              fontWeight: 500, textDecoration: "none",
              border: `1px solid ${hoveredBtn === "wa" ? "rgba(59,130,246,0.5)" : "rgba(255,255,255,0.1)"}`,
              transition: "all 0.3s",
            }}>
            WhatsApp
          </a>
        </div>
      </FadeIn>
      <FadeIn delay={0.35}>
        <p style={{
          marginTop: 24, position: "relative",
        }}>
          <a href="mailto:faizan@selvoraconsulting.com" style={{
            color: "rgba(59,130,246,0.7)", textDecoration: "none",
            fontSize: "0.95rem", borderBottom: "1px solid rgba(59,130,246,0.2)",
            paddingBottom: 2, transition: "all 0.3s",
          }}>faizan@selvoraconsulting.com</a>
        </p>
      </FadeIn>
    </section>
  );
};

// ─── FOOTER ───
const Footer = () => (
  <footer style={{
    padding: "2rem 6%",
    borderTop: "1px solid rgba(255,255,255,0.04)",
    display: "flex", justifyContent: "space-between", alignItems: "center",
    flexWrap: "wrap", gap: "1rem",
  }}>
    <span style={{ fontSize: "0.78rem", color: "rgba(255,255,255,0.25)" }}>
      © 2026 Selvora Consulting. All rights reserved.
    </span>
    <div style={{ display: "flex", gap: 24 }}>
      {[
        { label: "LinkedIn", href: "https://www.linkedin.com/company/selvoraconsulting" },
        { label: "Email", href: "mailto:faizan@selvoraconsulting.com" },
        { label: "WhatsApp", href: "https://wa.me/923265722848" },
      ].map((l, i) => (
        <a key={i} href={l.href} target="_blank" style={{
          fontSize: "0.78rem", color: "rgba(255,255,255,0.25)",
          textDecoration: "none", transition: "color 0.3s",
        }}
        onMouseEnter={e => e.target.style.color = "#3B82F6"}
        onMouseLeave={e => e.target.style.color = "rgba(255,255,255,0.25)"}
        >{l.label}</a>
      ))}
    </div>
  </footer>
);

// ─── APP ───
export default function App() {
  return (
    <div style={{
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      background: "#070B14", color: "#fff", minHeight: "100vh",
      WebkitFontSmoothing: "antialiased",
    }}>
      <style>{`
        * { margin: 0; padding: 0; box-sizing: border-box; }
        html { scroll-behavior: smooth; }
        body { overflow-x: hidden; background: #070B14; }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.3; }
        }
        ::selection {
          background: rgba(59,130,246,0.3);
          color: #fff;
        }
        @media (max-width: 768px) {
          section { padding-left: 5% !important; padding-right: 5% !important; }
        }
      `}</style>
      <Nav />
      <Hero />
      <Services />
      <About />
      <Certifications />
      <Team />
      <Contact />
      <Footer />
    </div>
  );
}
