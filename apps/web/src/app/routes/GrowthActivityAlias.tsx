import { Navigate, useLocation, useParams } from 'react-router';
import { operatorUrl } from '../operator-url';

export default function GrowthActivityAlias() {
  const { businessId } = useParams();
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: operatorUrl(businessId, 'growth/activity'), search, hash }} replace />;
}
