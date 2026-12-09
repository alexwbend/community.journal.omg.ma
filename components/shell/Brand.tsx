import { Link } from "react-router";

// The omg.ma mark: the Moroccan flag star in a ring (omg.ma/site/logo.svg, as the login theme
// inlines it). The ring takes the text colour, so the mark holds in dark mode; the star keeps the
// flag's green.
export function Mark({ size = 28 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 300 300" fill="none" aria-hidden="true" className="shrink-0">
            <circle cx="150" cy="164" r="110" stroke="currentColor" strokeWidth="34" />
            <path d="M114.592 114.511L-0.00189209 114.619L130.448 214.209L150.01 199.27L70.9371 138.867L107.076 138.759L114.592 114.511Z" fill="#006233" />
            <path d="M185.479 114.55L149.97 -0.000732422L100.195 161.213L119.753 176.158L149.957 78.4256L161.223 114.528L185.479 114.55Z" fill="#006233" />
            <path d="M207.349 185.445L299.997 114.54L138.785 114.586L131.31 138.761L229.05 138.762L199.874 161.183L207.349 185.445Z" fill="#006233" />
            <path d="M149.978 229.22L242.747 299.949L192.888 138.764L168.71 138.76L198.912 236.493L169.615 214.248L149.978 229.22Z" fill="#006233" />
            <path d="M92.6517 185.381L57.3382 299.999L187.736 200.335L180.268 176.158L101.194 236.559L112.263 200.389L92.6517 185.381Z" fill="#006233" />
            <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M23.0733 159.644C23.0246 161.09 23 162.542 23 164C23 234.14 79.8598 291 150 291C160.91 291 171.498 289.624 181.602 287.037L143.985 256.809C104.245 254.272 71.2922 226.776 60.6331 189.827L23.0733 159.644Z"
                fill="currentColor"
            />
        </svg>
    );
}

// The mark and the wordmark, home on click. `label` names the experience beside the product
// (the backoffice says so, the public site does not).
export default function Brand({ label }: { label?: string }) {
    return (
        <Link to="/" className="flex items-center gap-2.5 !text-[var(--ink)] no-underline shrink-0">
            <Mark />
            <span className="flex flex-col leading-tight">
                <span className="font-semibold tracking-tight" style={{ fontFamily: "var(--font-mono)" }}>
                    journal<span className="text-[var(--muted)]">.omg.ma</span>
                </span>
                {label && <span className="text-xs text-[var(--muted)]">{label}</span>}
            </span>
        </Link>
    );
}
