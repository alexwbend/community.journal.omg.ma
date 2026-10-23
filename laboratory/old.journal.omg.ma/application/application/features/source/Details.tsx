import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Descriptions, Popover, Tag } from "antd";
import { Link } from "react-router";
import Markdown from "react-markdown";
import type { Components } from "react-markdown";
import type { Artifact } from "./Source";

function slugify(text: string) {
  return text.trim().replace(/\s+/g, "-").replace(/[^\w\u0600-\u06FF-]/g, "").toLowerCase();
}

interface Heading { level: number; text: string; slug: string }

function extractHeadings(markdown: string): Heading[] {
  return markdown.split("\n").flatMap((line) => {
    const m = line.match(/^(#{1,6})\s+(.+)/);
    if (!m || !m[1] || !m[2]) return [];
    const text = m[2];
    return [{ level: m[1].length, text, slug: slugify(text) }];
  });
}

function TableOfContents({ headings }: { headings: Heading[] }) {
  if (headings.length === 0) return null;
  return (
    <nav className="border rounded p-3 mb-4 text-sm" dir="rtl">
      <div className="font-semibold text-gray-700 mb-2">المحتويات</div>
      <ul className="space-y-1">
        {headings.map((h, i) => (
          <li key={i} style={{ paddingRight: `${(h.level - 1) * 12}px` }}>
            <a
              href={`#${h.slug}`}
              className="text-blue-600 hover:underline text-xs"
            >
              {h.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function makeHeadingComponents(): Components {
  const make = (Tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6") =>
    ({ children, ...props }: React.HTMLAttributes<HTMLHeadingElement>) => {
      const text = typeof children === "string" ? children : String(children ?? "");
      return <Tag id={slugify(text)} {...props}>{children}</Tag>;
    };
  return { h1: make("h1"), h2: make("h2"), h3: make("h3"), h4: make("h4"), h5: make("h5"), h6: make("h6") };
}

function Fingerprint({ artifact }: { artifact: Artifact }) {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: async () => {
      const url = new URL(
        `/issue/${artifact.number}/fingerprint`,
        "http://localhost:1337"
      );
      return fetch(url, { method: "POST" })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["artifact", artifact.number],
      });
    },
  });

  const query = useQuery({
    queryKey: ["fingerprint", artifact.fingerprint],
    queryFn: async () => {
      const url = new URL(
        `/fingerprint/${artifact.fingerprint}`,
        "http://localhost:1337"
      );
      return fetch(url).then((response) => response.json());
    },
    enabled: Boolean(artifact.fingerprint),
  });

  const popoverContent = query.data ? (
    <div className="text-sm space-y-2 max-w-md">
      <div className="flex gap-2">
        <span className="text-gray-500">Value:</span>
        <span className="font-mono text-xs break-all">{query.data.value}</span>
      </div>
      <div className="flex gap-2">
        <span className="text-gray-500">Issues:</span>
        <span>{query.data.Issues?.length ?? 0}</span>
      </div>
      <div className="flex gap-2">
        <span className="text-gray-500">Created:</span>
        <span>{new Date(query.data.createdAt).toLocaleDateString()}</span>
      </div>
      <div className="pt-2 border-t">
        <Link
          to={`/fingerprint/${artifact.fingerprint}`}
          className="text-blue-600 hover:underline"
        >
          View details →
        </Link>
      </div>
    </div>
  ) : (
    <span className="text-gray-400">Loading...</span>
  );

  return (
    <div className="flex items-center justify-between gap-2">
      {artifact.fingerprint ? (
        <Popover content={popoverContent} title="Fingerprint Details">
          <Tag color="blue" className="cursor-pointer">
            #{artifact.fingerprint}
          </Tag>
        </Popover>
      ) : (
        <span className="text-gray-400">Not generated</span>
      )}
      <Button
        size="small"
        loading={mutation.isPending}
        onClick={() => mutation.mutate()}
      >
        {artifact.fingerprint ? "Regenerate" : "Generate"}
      </Button>
    </div>
  );
}

export default function Details({ artifact, markdown }: { artifact: Artifact; markdown?: string }) {
  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  };

  return (
    <>
      <Descriptions bordered column={1}>
        <Descriptions.Item label="Date">
          {formatDate(artifact.date)}
        </Descriptions.Item>
        <Descriptions.Item label="PDF">
          <a
            href={artifact.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:underline"
          >
            {artifact.url}
          </a>
        </Descriptions.Item>
        <Descriptions.Item label="Created">
          {formatDate(artifact.createdAt)}
        </Descriptions.Item>
        <Descriptions.Item label="Updated">
          {formatDate(artifact.updatedAt)}
        </Descriptions.Item>
        <Descriptions.Item label="Fingerprint">
          <Fingerprint artifact={artifact} />
        </Descriptions.Item>
      </Descriptions>
      {markdown && (() => {
        const headings = extractHeadings(markdown);
        const components = makeHeadingComponents();
        return (
          <div className="mt-4 w-96">
            <TableOfContents headings={headings} />
            <div className="prose prose-sm max-w-none border rounded p-4 overflow-auto" dir="rtl">
              <Markdown components={components}>{markdown}</Markdown>
            </div>
          </div>
        );
      })()}
    </>
  );
}
