export default function Preview(properties: {
    document: { url?: string } | null | undefined
}) {
    return (
        <div className="h-[calc(100vh-10rem)]">
            <iframe
                src={properties.document.url}
                title="Document PDF preview"
                className="w-full h-full border-none"
            />
        </div>
    );
}