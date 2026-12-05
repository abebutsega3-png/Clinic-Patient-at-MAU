
import { useEffect, useState } from "react";
import image4 from "../../assets/image4.png";
import image5 from "../../assets/image5.png";
import image6 from "../../assets/image6.png";

const HERO_SLIDES = [
  { image: image5, alt: "Mekdela Amba University campus buildings and grounds" },
  { image: image6, alt: "A walkway on the Mekdela Amba University campus" },
  { image: image4, alt: "University graduates gathered on the Mekdela Amba University campus" },
];

export default function Hero() {
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);

  const nextSlide = () => {
    setCurrentSlide((prev) => (prev + 1) % HERO_SLIDES.length);
  };

  const previousSlide = () => {
    setCurrentSlide(
      (prev) => (prev - 1 + HERO_SLIDES.length) % HERO_SLIDES.length
    );
  };

  useEffect(() => {
    if (isHovered || isFocused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const interval = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % HERO_SLIDES.length);
    }, 5000);

    return () => clearInterval(interval);
  }, [isFocused, isHovered]);

  return (
    <section
      aria-label="Mekdela Amba University campus photographs"
      aria-roledescription="carousel"
      className="relative isolate min-h-[460px] w-full overflow-hidden bg-slate-950 sm:min-h-[560px] lg:min-h-[650px]"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocusCapture={() => setIsFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsFocused(false);
      }}
    >
      {HERO_SLIDES.map(({ image, alt }, index) => (
        <div
          key={image}
          role="group"
          aria-hidden={currentSlide !== index}
          aria-label={`Slide ${index + 1} of ${HERO_SLIDES.length}`}
          aria-roledescription="slide"
          className={`absolute inset-0 transition-opacity duration-700 ease-in-out motion-reduce:transition-none ${
            currentSlide === index ? "opacity-100" : "opacity-0"
          }`}
        >
          <img
            src={image}
            alt={alt}
            className="h-full w-full object-cover object-center"
            fetchPriority={index === 0 ? "high" : "auto"}
          />
        </div>
      ))}

      <div className="absolute inset-0 z-[5] bg-gradient-to-r from-slate-950/30 via-slate-950/10 to-slate-900/10" />
      <div className="absolute inset-0 z-[6] bg-gradient-to-t from-slate-950/25 via-transparent to-transparent" />
      <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-5">
        <div className="w-full max-w-4xl translate-y-4 border border-white/20 bg-blue-900/55 px-4 py-5 text-center shadow-xl backdrop-blur-sm sm:px-7 sm:py-6">
          <h1 className="font-light text-2xl tracking-wide text-white drop-shadow-lg sm:text-4xl md:text-5xl lg:text-6xl">
            MEKDELA AMBA UNIVERSITY
          </h1>
        </div>
      </div>

      <div className="absolute bottom-8 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3">
        {HERO_SLIDES.map(({ image }, index) => (
          <button
            key={image}
            type="button"
            onClick={() => setCurrentSlide(index)}
            aria-label={`Go to slide ${index + 1}`}
            aria-pressed={currentSlide === index}
            className={`h-2.5 rounded-full transition-all duration-200 ${
              currentSlide === index
                ? "w-10 bg-white"
                : "w-3 bg-white/50 hover:bg-white/80"
            }`}
          />
        ))}
      </div>

      <button
        type="button"
        onClick={previousSlide}
        aria-label="Previous slide"
        className="absolute left-4 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/30 text-2xl text-white backdrop-blur-sm transition hover:bg-black/60 sm:left-8"
      >
        &#8249;
      </button>

      <button
        type="button"
        onClick={nextSlide}
        aria-label="Next slide"
        className="absolute right-4 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/30 text-2xl text-white backdrop-blur-sm transition hover:bg-black/60 sm:right-8"
      >
        &#8250;
      </button>
    </section>
  );
}
