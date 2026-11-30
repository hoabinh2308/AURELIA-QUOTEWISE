'use client';

export default function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Đang tải dữ liệu tổng quan">
      {/* Open header skeleton */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="h-7 w-52 animate-pulse rounded-[8px] bg-[#DCE6F5]" />
          <div className="h-4 w-72 max-w-full animate-pulse rounded-[6px] bg-[#E8EFFA]" />
        </div>
        <div className="h-11 w-36 animate-pulse rounded-[12px] bg-[#DCE6F5]" />
      </div>

      {/* 2 Hero Money Cards + 3 Counter Pills */}
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="qw-dash-card h-36 animate-pulse bg-[#EEF4FC]" />
          <div className="qw-dash-card h-36 animate-pulse bg-[#EEF4FC]" />
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="qw-dash-card h-20 animate-pulse bg-[#EEF4FC]" />
          <div className="qw-dash-card h-20 animate-pulse bg-[#EEF4FC]" />
          <div className="qw-dash-card h-20 animate-pulse bg-[#EEF4FC]" />
        </div>
      </div>

      {/* 2 Spacious Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="qw-dash-card h-[310px] animate-pulse bg-[#EEF4FC] lg:col-span-7" />
        <div className="qw-dash-card h-[310px] animate-pulse bg-[#EEF4FC] lg:col-span-5" />
      </div>

      {/* Full-width Recent Batches */}
      <div className="qw-dash-card h-48 animate-pulse bg-[#EEF4FC]" />
    </div>
  );
}
