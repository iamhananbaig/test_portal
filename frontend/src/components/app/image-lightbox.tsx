import * as React from "react"

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

/** A thumbnail that opens full size in a dialog (question, option and answer images). */
export function ZoomableImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <button
        type="button"
        className={cn("block w-fit cursor-zoom-in rounded-md border bg-background", className)}
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
        aria-label={`Enlarge ${alt}`}
      >
        <img src={src} alt={alt} className="max-h-[inherit] rounded-md object-contain" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[min(90vw,64rem)] p-2 sm:max-w-[min(90vw,64rem)]">
          <DialogTitle className="sr-only">{alt}</DialogTitle>
          <img src={src} alt={alt} className="max-h-[80vh] w-full rounded object-contain" />
        </DialogContent>
      </Dialog>
    </>
  )
}
