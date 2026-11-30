import Image from 'next/image';
import type { QuoteWiseImageAsset } from '@/lib/images';

export default function EmptyStateCard({
  title,
  text,
  image,
  transparentImage = false,
  action,
}: {
  title: string;
  text: string;
  image?: QuoteWiseImageAsset;
  transparentImage?: boolean;
  action: React.ReactNode;
}) {
  return (
    <div className="card-interactive flex flex-col justify-between p-6">
      <div>
        {image &&
          (transparentImage ? (
            <div className="mb-4 flex justify-start">
              <Image
                src={image.src}
                alt={image.alt}
                width={image.width}
                height={image.height}
                quality={80}
                className="h-[160px] w-[160px] object-contain"
              />
            </div>
          ) : (
            <div className="mb-5 overflow-hidden rounded-[20px] border border-[#DCE6F5] bg-[#ECF3FE]">
              <Image
                src={image.src}
                alt={image.alt}
                width={image.width}
                height={image.height}
                quality={80}
                sizes="(min-width: 768px) 460px, 92vw"
                className="h-auto w-full object-cover"
              />
            </div>
          ))}
        <h3 className="text-lg font-bold text-[#0B1321]">{title}</h3>
        <p className="mb-5 mt-2 text-sm leading-relaxed text-[#475569]">{text}</p>
      </div>
      <div>{action}</div>
    </div>
  );
}
