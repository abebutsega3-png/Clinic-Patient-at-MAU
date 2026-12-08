import mauLogo from '../assets/images.jpg';

export default function MauClinicLogo({ className = 'h-10 w-10' }) {
  return (
    <img
      src={mauLogo}
      alt="Mekdela Amba University"
      className={`${className} shrink-0 object-contain`}
    />
  );
}